import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { PrismaClient } from '@prisma/client';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const prisma = globalThis.__washroomPrisma || new PrismaClient();
globalThis.__washroomPrisma = prisma;
const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*'
  }
});

app.use(cors());
app.use(express.json());

let initPromise;

async function ensureState() {
  let state = await prisma.queueState.findFirst();
  if (!state) {
    state = await prisma.queueState.create({
      data: {
        currentUser: null,
        currentUserSince: null,
        queue: '[]',
        history: '[]',
        reports: '[]'
      }
    });
  }
  return state;
}

async function saveState(payload) {
  const state = await ensureState();
  return prisma.queueState.update({
    where: { id: state.id },
    data: payload
  });
}

async function ensureDefaultEmployees() {
  const count = await prisma.employee.count();
  if (count > 0) return;

  await prisma.employee.createMany({
    data: [
      { name: 'Rahul', isActive: true },
      { name: 'Priya', isActive: true },
      { name: 'Aman', isActive: true },
      { name: 'Neha', isActive: true },
      { name: 'Sandeep', isActive: true }
    ]
  });
}

function normalizeEmployees(employees) {
  return employees.map((employee) => ({
    id: employee.id,
    name: employee.name,
    isActive: employee.isActive,
    avatar: employee.avatar || null
  }));
}

async function getEmployees() {
  const employees = await prisma.employee.findMany({ orderBy: { name: 'asc' } });
  return normalizeEmployees(employees);
}

async function buildStateSnapshot() {
  const state = await ensureState();
  const employees = await getEmployees();
  return {
    currentUser: state.currentUser,
    currentUserSince: state.currentUserSince,
    queue: JSON.parse(state.queue || '[]'),
    history: JSON.parse(state.history || '[]'),
    reports: JSON.parse(state.reports || '[]'),
    employees,
    activeEmployees: employees.filter((employee) => employee.isActive !== false)
  };
}

async function emitState() {
  const snapshot = await buildStateSnapshot();
  io.emit('state', snapshot);
  return snapshot;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/employees', async (_req, res) => {
  const employees = await getEmployees();
  res.json(employees);
});

app.post('/api/employees', async (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name) {
    return res.status(400).json({ error: 'Employee name is required' });
  }

  const existing = await prisma.employee.findFirst({ where: { name } });
  if (existing) {
    return res.status(409).json({ error: 'Employee already exists' });
  }

  const employee = await prisma.employee.create({
    data: {
      name,
      isActive: req.body?.isActive !== false
    }
  });

  const state = await emitState();
  res.json({ ok: true, employee, state });
});

app.put('/api/employees/:id', async (req, res) => {
  const id = Number(req.params.id);
  const name = String(req.body?.name || '').trim();
  if (!name) {
    return res.status(400).json({ error: 'Employee name is required' });
  }

  const employee = await prisma.employee.update({
    where: { id },
    data: {
      name,
      isActive: req.body?.isActive ?? undefined
    }
  });

  const state = await emitState();
  res.json({ ok: true, employee, state });
});

app.delete('/api/employees/:id', async (req, res) => {
  const id = Number(req.params.id);
  await prisma.employee.delete({ where: { id } });
  const state = await emitState();
  res.json({ ok: true, state });
});

app.get('/api/state', async (_req, res) => {
  const state = await buildStateSnapshot();
  res.json(state);
});

app.post('/api/login', async (req, res) => {
  const employee = String(req.body?.employee || '').trim();
  if (!employee) {
    res.status(400).json({ error: 'Please enter a name' });
    return;
  }
  await prisma.session.create({ data: { employee } });
  res.json({ ok: true });
});

app.post('/api/action', async (req, res) => {
  const { type, employee, report } = req.body;
  const state = await ensureState();
  const queue = JSON.parse(state.queue || '[]');
  const history = JSON.parse(state.history || '[]');
  const reports = JSON.parse(state.reports || '[]');

  if (type === 'join') {
    const normalizedEmployee = String(employee || '').trim();
    if (!normalizedEmployee) {
      return res.status(400).json({ error: 'Employee is required' });
    }
    if (state.currentUser === normalizedEmployee) {
      return res.json({ ok: true, message: 'You are already inside the washroom.', state: await buildStateSnapshot() });
    }
    if (!state.currentUser) {
      const now = new Date().toISOString();
      await saveState({ currentUser: normalizedEmployee, currentUserSince: now, queue: JSON.stringify(queue), reports: JSON.stringify(reports) });
      const snapshot = await emitState();
      return res.json({ ok: true, message: 'Washroom is now occupied.', state: snapshot });
    }
    if (!queue.includes(normalizedEmployee)) {
      queue.push(normalizedEmployee);
      await saveState({ queue: JSON.stringify(queue), reports: JSON.stringify(reports) });
      const snapshot = await emitState();
      return res.json({ ok: true, message: 'You have been added to the waiting queue.', state: snapshot });
    }
    const snapshot = await buildStateSnapshot();
    return res.json({ ok: true, message: 'You are already in the queue.', state: snapshot });
  }

  if (type === 'leave') {
    const normalizedEmployee = String(employee || '').trim();
    const nextQueue = queue.filter((name) => name !== normalizedEmployee);
    await saveState({ queue: JSON.stringify(nextQueue), reports: JSON.stringify(reports) });
    const snapshot = await emitState();
    return res.json({ ok: true, message: 'You left the queue.', state: snapshot });
  }

  if (type === 'done') {
    const normalizedEmployee = String(employee || '').trim();
    if (state.currentUser !== normalizedEmployee) {
      return res.json({ ok: false, error: 'Only the current user can finish' });
    }
    const nextUser = queue[0] || null;
    const now = new Date();
    const since = new Date(state.currentUserSince || now.toISOString());
    const duration = Math.max(1, Math.round((now - since) / 1000));
    history.unshift({
      employee: normalizedEmployee,
      inTime: state.currentUserSince,
      outTime: now.toISOString(),
      duration,
      date: now.toISOString().slice(0, 10)
    });
    await saveState({
      currentUser: nextUser,
      currentUserSince: nextUser ? now.toISOString() : null,
      queue: JSON.stringify(nextUser ? queue.slice(1) : []),
      history: JSON.stringify(history),
      reports: JSON.stringify(reports)
    });
    const snapshot = await emitState();
    return res.json({ ok: true, message: 'Washroom usage completed.', state: snapshot });
  }

  if (type === 'use') {
    const normalizedEmployee = String(employee || '').trim();
    const now = new Date().toISOString();
    if (!state.currentUser) {
      await saveState({ currentUser: normalizedEmployee, currentUserSince: now, queue: JSON.stringify(queue), reports: JSON.stringify(reports) });
      const snapshot = await emitState();
      return res.json({ ok: true, message: 'You are now using the washroom.', state: snapshot });
    }
    if (!queue.includes(normalizedEmployee)) {
      queue.push(normalizedEmployee);
      await saveState({ queue: JSON.stringify(queue), reports: JSON.stringify(reports) });
      const snapshot = await emitState();
      return res.json({ ok: true, message: 'You have been added to the waiting queue.', state: snapshot });
    }
    const snapshot = await buildStateSnapshot();
    return res.json({ ok: true, message: 'You are already in the queue.', state: snapshot });
  }

  if (type === 'kiosk-toggle') {
    const normalizedEmployee = String(employee || '').trim();
    if (!normalizedEmployee) {
      return res.status(400).json({ error: 'Employee is required' });
    }

    if (state.currentUser === normalizedEmployee) {
      const now = new Date();
      const since = new Date(state.currentUserSince || now.toISOString());
      const duration = Math.max(1, Math.round((now - since) / 1000));
      const nextUser = queue[0] || null;
      history.unshift({
        employee: normalizedEmployee,
        inTime: state.currentUserSince || now.toISOString(),
        outTime: now.toISOString(),
        duration,
        date: now.toISOString().slice(0, 10)
      });
      await saveState({
        currentUser: nextUser,
        currentUserSince: nextUser ? now.toISOString() : null,
        queue: JSON.stringify(nextUser ? queue.slice(1) : []),
        history: JSON.stringify(history),
        reports: JSON.stringify(reports)
      });
      const snapshot = await emitState();
      return res.json({ ok: true, message: 'Washroom session completed.', state: snapshot });
    }

    if (!state.currentUser) {
      const now = new Date().toISOString();
      await saveState({ currentUser: normalizedEmployee, currentUserSince: now, queue: JSON.stringify(queue), reports: JSON.stringify(reports) });
      const snapshot = await emitState();
      return res.json({ ok: true, message: 'Washroom is now occupied.', state: snapshot });
    }

    if (!queue.includes(normalizedEmployee)) {
      queue.push(normalizedEmployee);
      await saveState({ queue: JSON.stringify(queue), reports: JSON.stringify(reports) });
      const snapshot = await emitState();
      return res.json({ ok: true, message: 'You have been added to the waiting queue.', state: snapshot });
    }

    const snapshot = await buildStateSnapshot();
    return res.json({ ok: true, message: 'You are already in the queue.', state: snapshot });
  }

  if (type === 'report') {
    const trimmedReport = String(report || '').trim();
    if (!trimmedReport) {
      return res.status(400).json({ error: 'Report is required' });
    }
    reports.unshift({ employee: employee || 'Unknown', report: trimmedReport, at: new Date().toISOString() });
    await saveState({ reports: JSON.stringify(reports) });
    const snapshot = await emitState();
    return res.json({ ok: true, message: 'Report submitted.', state: snapshot });
  }

  if (type === 'admin-set') {
    const name = String(employee || '').trim();
    if (!name) {
      return res.status(400).json({ error: 'Name is required' });
    }
    await saveState({ currentUser: name, currentUserSince: new Date().toISOString(), queue: JSON.stringify(queue), history: JSON.stringify(history), reports: JSON.stringify(reports) });
    const snapshot = await emitState();
    return res.json({ ok: true, state: snapshot });
  }

  if (type === 'admin-force-done') {
    const currentName = state.currentUser;
    if (!currentName) {
      const snapshot = await buildStateSnapshot();
      return res.json({ ok: true, state: snapshot });
    }
    const nextUser = queue[0] || null;
    const now = new Date();
    const since = new Date(state.currentUserSince || now.toISOString());
    const duration = Math.max(1, Math.round((now - since) / 1000));
    history.unshift({ employee: currentName, inTime: state.currentUserSince || now.toISOString(), outTime: now.toISOString(), duration, date: now.toISOString().slice(0, 10) });
    await saveState({ currentUser: nextUser, currentUserSince: nextUser ? now.toISOString() : null, queue: JSON.stringify(nextUser ? queue.slice(1) : []), history: JSON.stringify(history), reports: JSON.stringify(reports) });
    const snapshot = await emitState();
    return res.json({ ok: true, state: snapshot });
  }

  if (type === 'admin-clear') {
    await saveState({ currentUser: null, currentUserSince: null, queue: '[]', history: JSON.stringify(history), reports: JSON.stringify(reports) });
    const snapshot = await emitState();
    return res.json({ ok: true, state: snapshot });
  }

  res.status(400).json({ error: 'Unknown action' });
});

app.post('/api/admin/reset', async (_req, res) => {
  await saveState({ currentUser: null, currentUserSince: null, queue: '[]', history: '[]', reports: '[]' });
  const snapshot = await emitState();
  res.json({ ok: true, state: snapshot });
});

app.get('/api/admin/stats', async (_req, res) => {
  const state = await ensureState();
  const history = JSON.parse(state.history || '[]');
  const visits = history.length;
  const avgDuration = visits ? Math.round(history.reduce((sum, item) => sum + item.duration, 0) / visits) : 0;
  const longestVisit = visits ? Math.max(...history.map((item) => item.duration)) : 0;
  const freq = history.reduce((acc, item) => {
    acc[item.employee] = (acc[item.employee] || 0) + 1;
    return acc;
  }, {});
  const mostFrequentUser = Object.entries(freq).sort((a, b) => b[1] - a[1])[0]?.[0] || 'None';
  res.json({ visits, avgDuration, longestVisit, mostFrequentUser, queueLength: JSON.parse(state.queue || '[]').length, currentUser: state.currentUser, reportCount: JSON.parse(state.reports || '[]').length });
});

if (!process.env.VERCEL) {
  app.get('*', (_req, res) => {
    res.sendFile(path.join(__dirname, '../dist/index.html'));
  });
}

io.on('connection', (socket) => {
  socket.emit('state', {
    currentUser: null,
    currentUserSince: null,
    queue: [],
    history: [],
    reports: [],
    employees: [],
    activeEmployees: []
  });
  socket.on('request-state', async () => {
    const snapshot = await buildStateSnapshot();
    socket.emit('state', snapshot);
  });
});

export async function init() {
  if (!initPromise) {
    initPromise = (async () => {
      await prisma.$connect();
      await ensureDefaultEmployees();
      await ensureState();
    })();
  }
  return initPromise;
}

async function start() {
  await init();
  const port = Number(process.env.PORT) || 4000;
  server.listen(port, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${port}`);
  });
}

if (!process.env.VERCEL) {
  start().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}

export default app;
