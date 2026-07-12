import { motion, AnimatePresence } from 'framer-motion';
import { Toaster, toast } from 'react-hot-toast';
import { Routes, Route, Navigate, useNavigate } from 'react-router-dom';
import { useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { CircleUserRound, DoorOpen, FileText, ShieldCheck } from 'lucide-react';

const socket = io('http://localhost:4000', { transports: ['websocket', 'polling'] });

function App() {
  const navigate = useNavigate();
  const [employee, setEmployee] = useState(() => localStorage.getItem('employee') || '');
  const [state, setState] = useState({ currentUser: null, currentUserSince: null, queue: [], history: [], reports: [], employees: [], activeEmployees: [] });
  const [adminAuth, setAdminAuth] = useState({ username: '', password: '' });
  const [adminLoggedIn, setAdminLoggedIn] = useState(false);
  const [adminStats, setAdminStats] = useState(null);
  const [adminOverrideName, setAdminOverrideName] = useState('');
  const [reportOpen, setReportOpen] = useState(false);
  const [reportText, setReportText] = useState('');
  const [now, setNow] = useState(Date.now());
  const notificationSentRef = useRef('');

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const loadState = async () => {
      try {
        const res = await fetch('/api/state');
        const data = await res.json();
        setState({ ...data, reports: data.reports || [], employees: data.employees || [], activeEmployees: data.activeEmployees || [] });
      } catch (error) {
        console.error(error);
      }
    };
    loadState();
    socket.on('state', (next) => setState({ ...next, reports: next.reports || [], employees: next.employees || [], activeEmployees: next.activeEmployees || [] }));
    socket.emit('request-state');
    return () => socket.off('state');
  }, []);

  useEffect(() => {
    if (employee) {
      localStorage.setItem('employee', employee);
    } else {
      localStorage.removeItem('employee');
    }
  }, [employee]);

  useEffect(() => {
    if (!employee || !('Notification' in window) || Notification.permission === 'denied') return;
    if (Notification.permission === 'default') {
      Notification.requestPermission().catch(() => {});
    }
  }, [employee]);

  useEffect(() => {
    if (!employee || !state.queue.includes(employee) || state.currentUser || !('Notification' in window) || Notification.permission !== 'granted') return;
    if (document.visibilityState !== 'visible' && notificationSentRef.current !== `ready-${state.queue.join(',')}`) {
      new Notification('Washroom is ready', {
        body: 'You were in the queue and it is now ready to use.'
      });
      notificationSentRef.current = `ready-${state.queue.join(',')}`;
    }
  }, [employee, state.currentUser, state.queue]);

  const isCurrentUser = !!(employee && state.currentUser === employee);
  const isQueued = !!(employee && state.queue.includes(employee));
  const isFree = !state.currentUser;

  const actionLabel = useMemo(() => {
    if (isCurrentUser) return 'Inside washroom';
    if (isQueued) return 'Waiting in queue';
    return 'Ready';
  }, [isCurrentUser, isQueued]);

  const elapsedSeconds = state.currentUserSince ? Math.floor((now - new Date(state.currentUserSince).getTime()) / 1000) : 0;

  const formatTime = (seconds) => {
    const mins = String(Math.floor(seconds / 60)).padStart(2, '0');
    const secs = String(seconds % 60).padStart(2, '0');
    return `${mins}:${secs}`;
  };

  const fetchStats = async () => {
    const res = await fetch('/api/admin/stats');
    const data = await res.json();
    setAdminStats(data);
  };

  useEffect(() => {
    if (adminLoggedIn) {
      fetchStats();
    }
  }, [adminLoggedIn]);

  const handleLogin = async () => {
    const trimmedEmployee = employee.trim();
    if (!trimmedEmployee) {
      toast.error('Please enter your name');
      return;
    }

    setEmployee(trimmedEmployee);
    localStorage.setItem('employee', trimmedEmployee);
    navigate('/dashboard');
    toast.success(`Welcome, ${trimmedEmployee}`);

    try {
      await fetch('/api/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ employee: trimmedEmployee })
      });
    } catch (error) {
      console.error('Login sync failed', error);
    }
  };

  const sendAction = async (type, payload = {}) => {
    if (!employee && type !== 'admin-set' && type !== 'admin-force-done' && type !== 'admin-clear') return;
    const body = { type, employee: payload.employee || employee };
    if (payload.report) body.report = payload.report;
    try {
      const res = await fetch('/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      const data = await res.json();
      if (data.ok) {
        setState({ ...data.state, reports: data.state.reports || [], employees: data.state.employees || [], activeEmployees: data.state.activeEmployees || [] });
        if (type === 'join' || type === 'use' || type === 'kiosk-toggle') {
          toast.success(data.message || 'Updated');
        }
        if (type === 'leave') {
          toast('Queue left', { icon: '✕' });
        }
        if (type === 'done') {
          toast.success('Washroom usage completed');
        }
        if (type === 'report') {
          toast.success('Report submitted');
        }
      }
    } catch (error) {
      toast.error('Connection issue. Please retry.');
    }
  };

  const handlePrimaryAction = async () => {
    if (!employee) return;
    if (!state.currentUser) {
      await sendAction('use');
    } else {
      await sendAction('join');
    }
  };

  const handleKioskTap = async (name) => {
    await sendAction('kiosk-toggle', { employee: name });
  };

  const handleLogout = () => {
    localStorage.removeItem('employee');
    setEmployee('');
    navigate('/');
  };

  const handleAdminLogin = async () => {
    if (adminAuth.username === 'admin' && adminAuth.password === 'admin123') {
      setAdminLoggedIn(true);
      toast.success('Admin access granted');
      return;
    }
    toast.error('Invalid admin credentials');
  };

  const handleAdminOverride = async () => {
    const name = adminOverrideName.trim();
    if (!name) {
      toast.error('Enter a name to update the status');
      return;
    }
    await sendAction('admin-set', { employee: name });
    toast.success(`Current washroom status updated for ${name}`);
  };

  const handleAdminForceDone = async () => {
    await sendAction('admin-force-done');
    toast.success('Washroom usage was force completed');
  };

  const handleAdminClearQueue = async () => {
    await sendAction('admin-clear');
    toast.success('Queue cleared');
  };

  const handleReportSubmit = async () => {
    const trimmed = reportText.trim();
    if (!trimmed) {
      toast.error('Please describe the issue');
      return;
    }
    await sendAction('report', { report: trimmed });
    setReportOpen(false);
    setReportText('');
  };

  const resetSystem = async () => {
    await fetch('/api/admin/reset', { method: 'POST' });
    setState({ currentUser: null, currentUserSince: null, queue: [], history: [], reports: [], employees: [], activeEmployees: [] });
    toast.success('System reset');
  };

  const exportHistory = () => {
    const rows = state.history.map((entry) => [entry.employee, entry.inTime, entry.outTime, entry.duration].join(','));
    const csv = ['employee,inTime,outTime,duration', ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'washroom-history.csv';
    link.click();
    URL.revokeObjectURL(url);
    toast.success('History exported');
  };

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(59,130,246,0.25),_transparent_30%),linear-gradient(135deg,_#eef2ff_0%,_#fdf2f8_40%,_#dbeafe_100%)] text-slate-800">
      <Toaster position="top-right" />
      <Routes>
        <Route path="/" element={<LoginPage employee={employee} setEmployee={setEmployee} handleLogin={handleLogin} />} />
        <Route
          path="/dashboard"
          element={employee ? (
            <DashboardPage
              employee={employee}
              state={state}
              now={now}
              elapsedSeconds={elapsedSeconds}
              actionLabel={actionLabel}
              isCurrentUser={isCurrentUser}
              isQueued={isQueued}
              isFree={isFree}
              formatTime={formatTime}
              onPrimaryAction={handlePrimaryAction}
              onLeave={() => sendAction('leave')}
              onDone={() => sendAction('done')}
              onReportOpen={() => setReportOpen(true)}
              onLogout={handleLogout}
            />
          ) : <Navigate to="/" replace />}
        />
        <Route path="/kiosk" element={<KioskPage state={state} now={now} onTap={handleKioskTap} />} />
        <Route
          path="/admin"
          element={
            <AdminPage
              adminAuth={adminAuth}
              setAdminAuth={setAdminAuth}
              adminLoggedIn={adminLoggedIn}
              setAdminLoggedIn={setAdminLoggedIn}
              adminStats={adminStats}
              adminOverrideName={adminOverrideName}
              setAdminOverrideName={setAdminOverrideName}
              handleAdminLogin={handleAdminLogin}
              handleAdminOverride={handleAdminOverride}
              handleAdminForceDone={handleAdminForceDone}
              handleAdminClearQueue={handleAdminClearQueue}
              resetSystem={resetSystem}
              exportHistory={exportHistory}
              state={state}
            />
          }
        />
      </Routes>
      <AnimatePresence>
        {reportOpen && (
          <ReportModal
            reportText={reportText}
            setReportText={setReportText}
            onClose={() => setReportOpen(false)}
            onSubmit={handleReportSubmit}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function LoginPage({ employee, setEmployee, handleLogin }) {
  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10">
      <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="w-full max-w-md rounded-[32px] border border-white/70 bg-white/70 p-8 shadow-[0_20px_60px_rgba(59,130,246,0.2)] backdrop-blur-xl">
        <div className="mb-6 flex justify-center">
          <div className="rounded-2xl bg-gradient-to-br from-blue-600 via-cyan-500 to-fuchsia-500 p-4 text-white shadow-lg"><DoorOpen size={28} /></div>
        </div>
        <h1 className="text-center text-2xl font-semibold">Office Washroom Queue System</h1>
        <p className="mt-2 text-center text-sm text-slate-600">Please type your name to continue.</p>
        <div className="mt-8 space-y-4">
          <label className="block text-sm font-medium text-slate-700">Employee</label>
          <input
            value={employee}
            onChange={(e) => setEmployee(e.target.value)}
            placeholder="Enter name"
            className="w-full rounded-2xl border border-slate-200 bg-white/80 px-4 py-3 outline-none ring-0"
          />
          <button onClick={handleLogin} className="w-full rounded-2xl bg-gradient-to-r from-blue-600 via-cyan-500 to-indigo-600 px-4 py-3 font-semibold text-white shadow-lg transition hover:scale-[1.01]">Login</button>
        </div>
      </motion.div>
    </div>
  );
}

function DashboardPage({ employee, state, now, elapsedSeconds, actionLabel, isCurrentUser, isQueued, isFree, formatTime, onPrimaryAction, onLeave, onDone, onReportOpen, onLogout }) {
  const statusText = isCurrentUser ? 'OCCUPIED' : isFree ? 'FREE TO USE' : 'WAITING';
  const statusColor = isCurrentUser ? 'text-rose-600' : isFree ? 'text-emerald-600' : 'text-amber-600';
  const primaryActionLabel = isFree ? '🚻 I WANT TO USE' : '🧑‍🤝‍🧑 JOIN QUEUE';

  return (
    <div className="mx-auto flex min-h-screen max-w-7xl flex-col px-4 py-6 lg:px-6">
      <motion.header initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="mb-6 rounded-[28px] border border-white/70 bg-gradient-to-r from-blue-600 via-cyan-500 to-fuchsia-500 p-4 text-white shadow-[0_16px_40px_rgba(37,99,235,0.25)]">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-2xl bg-white/20 p-3"><DoorOpen size={24} /></div>
            <div>
              <h1 className="text-xl font-semibold">Welcome {employee}</h1>
              <p className="text-sm text-blue-50">Real-time washroom queue status for your office</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <button onClick={onReportOpen} className="rounded-2xl border border-white/30 bg-white/15 px-3 py-2 text-sm font-medium shadow-sm">Report issue</button>
            <button onClick={onLogout} className="rounded-2xl bg-white/20 px-3 py-2 text-sm font-medium shadow-sm">Logout</button>
          </div>
        </div>
      </motion.header>

      <main className="grid flex-1 gap-6 lg:grid-cols-[2fr_1fr]">
        <div className="space-y-6">
          <motion.section initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} className="rounded-[28px] border border-white/70 bg-white/80 p-6 shadow-[0_16px_40px_rgba(148,163,184,0.16)] backdrop-blur-xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm font-medium uppercase tracking-[0.2em] text-slate-500">Washroom status</p>
                <h2 className={`mt-2 text-3xl font-semibold ${statusColor}`}>{statusText}</h2>
                <div className="mt-4 flex items-center gap-3 text-slate-600">
                  <div className={`h-3 w-3 rounded-full ${isCurrentUser ? 'bg-rose-500' : isFree ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                  <span>{isCurrentUser ? `Current user: ${state.currentUser}` : isFree ? 'Nobody is using the washroom right now.' : 'You are waiting for the washroom.'}</span>
                </div>
              </div>
              <div className="rounded-2xl bg-gradient-to-br from-cyan-500 to-indigo-600 p-4 text-white"><DoorOpen size={34} /></div>
            </div>
            <div className="mt-6 grid gap-4 md:grid-cols-3">
              <div className="rounded-2xl bg-gradient-to-br from-blue-50 to-cyan-50 p-4">
                <p className="text-sm text-slate-500">Current User</p>
                <p className="mt-1 text-xl font-semibold">{state.currentUser || 'None'}</p>
              </div>
              <div className="rounded-2xl bg-gradient-to-br from-fuchsia-50 to-rose-50 p-4">
                <p className="text-sm text-slate-500">Started</p>
                <p className="mt-1 text-xl font-semibold">{state.currentUserSince ? new Date(state.currentUserSince).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—'}</p>
              </div>
              <div className="rounded-2xl bg-gradient-to-br from-emerald-50 to-lime-50 p-4">
                <p className="text-sm text-slate-500">Live Timer</p>
                <p className="mt-1 text-xl font-semibold">{formatTime(elapsedSeconds)}</p>
              </div>
            </div>
          </motion.section>

          <motion.section initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 }} className="rounded-[28px] border border-white/70 bg-white/80 p-6 shadow-[0_16px_40px_rgba(148,163,184,0.16)] backdrop-blur-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-semibold">Today's History</h3>
              <div className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-600">Newest first</div>
            </div>
            <div className="space-y-3">
              {state.history.slice(0, 5).map((item, index) => (
                <motion.div key={`${item.employee}-${index}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="flex flex-col gap-2 rounded-2xl border border-slate-100 bg-slate-50 p-3 md:flex-row md:items-center md:justify-between">
                  <div>
                    <p className="font-semibold">{item.employee}</p>
                    <p className="text-sm text-slate-500">{new Date(item.inTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} → {new Date(item.outTime).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</p>
                  </div>
                  <div className="text-sm text-slate-600">{item.duration}s</div>
                </motion.div>
              ))}
            </div>
          </motion.section>
        </div>

        <div className="space-y-6">
          <motion.section initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} className="rounded-[28px] border border-white/70 bg-white/80 p-6 shadow-[0_16px_40px_rgba(148,163,184,0.16)] backdrop-blur-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">Waiting Queue</h3>
              <div className="rounded-full bg-blue-50 px-3 py-1 text-sm text-blue-600">{state.queue.length} waiting</div>
            </div>
            <div className="mt-4 space-y-3">
              {state.queue.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 p-4 text-center text-sm text-slate-500">No one is waiting.</div>
              ) : state.queue.map((name, index) => (
                <motion.div key={name} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} className="flex items-center justify-between rounded-2xl border border-slate-100 bg-slate-50 p-3">
                  <div className="flex items-center gap-3">
                    <div className="rounded-full bg-gradient-to-br from-blue-500 to-indigo-500 p-2 text-white"><CircleUserRound size={18} /></div>
                    <div>
                      <p className="font-medium">{name}</p>
                      <p className="text-sm text-slate-500">Queue position {index + 1}</p>
                    </div>
                  </div>
                  <div className="text-sm text-slate-500">Waiting</div>
                </motion.div>
              ))}
            </div>
          </motion.section>

          <motion.section initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 }} className="rounded-[28px] border border-white/70 bg-white/80 p-6 shadow-[0_16px_40px_rgba(148,163,184,0.16)] backdrop-blur-xl">
            <div className="grid gap-3">
              <button onClick={onPrimaryAction} disabled={isCurrentUser || isQueued} className="rounded-2xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-3 font-semibold text-white shadow-lg transition disabled:cursor-not-allowed disabled:opacity-50">{primaryActionLabel}</button>
              <button onClick={onLeave} disabled={!isQueued} className="rounded-2xl bg-gradient-to-r from-amber-500 to-orange-500 px-4 py-3 font-semibold text-white shadow-lg transition disabled:cursor-not-allowed disabled:opacity-50">❌ LEAVE QUEUE</button>
              <button onClick={onDone} disabled={!isCurrentUser} className="rounded-2xl bg-gradient-to-r from-emerald-500 to-lime-500 px-4 py-3 font-semibold text-white shadow-lg transition disabled:cursor-not-allowed disabled:opacity-50">✅ DONE</button>
            </div>
            <div className="mt-4 rounded-2xl bg-slate-50 p-3 text-sm text-slate-600">Current status: {actionLabel}</div>
          </motion.section>
        </div>
      </main>
    </div>
  );
}

function AdminPage({ adminAuth, setAdminAuth, adminLoggedIn, setAdminLoggedIn, adminStats, adminOverrideName, setAdminOverrideName, handleAdminLogin, handleAdminOverride, handleAdminForceDone, handleAdminClearQueue, resetSystem, exportHistory, state }) {
  const [draftName, setDraftName] = useState('');
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const employees = state.employees || [];

  const handleAddEmployee = async () => {
    const trimmed = draftName.trim();
    if (!trimmed) return;
    try {
      const res = await fetch('/api/employees', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed })
      });
      const data = await res.json();
      if (data.ok) {
        setDraftName('');
        toast.success('Employee added');
      }
    } catch (error) {
      toast.error('Unable to add employee');
    }
  };

  const handleEditEmployee = async (id) => {
    const trimmed = editName.trim();
    if (!trimmed) return;
    try {
      const res = await fetch(`/api/employees/${id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed })
      });
      const data = await res.json();
      if (data.ok) {
        setEditingId(null);
        setEditName('');
        toast.success('Employee updated');
      }
    } catch (error) {
      toast.error('Unable to update employee');
    }
  };

  const handleToggleEmployee = async (employee) => {
    try {
      const res = await fetch(`/api/employees/${employee.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: employee.name, isActive: !employee.isActive })
      });
      const data = await res.json();
      if (data.ok) {
        toast.success(employee.isActive ? 'Employee disabled' : 'Employee enabled');
      }
    } catch (error) {
      toast.error('Unable to update employee');
    }
  };

  const handleDeleteEmployee = async (id) => {
    try {
      const res = await fetch(`/api/employees/${id}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.ok) {
        toast.success('Employee removed');
      }
    } catch (error) {
      toast.error('Unable to remove employee');
    }
  };

  return (
    <div className="mx-auto flex min-h-screen max-w-6xl flex-col justify-center px-4 py-10">
      <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="rounded-[32px] border border-white/70 bg-white/80 p-8 shadow-[0_16px_40px_rgba(148,163,184,0.16)] backdrop-blur-xl">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-semibold">Admin Panel</h1>
            <p className="text-sm text-slate-600">Manage the washroom queue, history, and employee roster</p>
          </div>
          <div className="rounded-full bg-blue-50 px-3 py-2 text-sm text-blue-700">Secure access</div>
        </div>
        {!adminLoggedIn ? (
          <div className="max-w-md space-y-4">
            <input value={adminAuth.username} onChange={(e) => setAdminAuth({ ...adminAuth, username: e.target.value })} className="w-full rounded-2xl border border-slate-200 px-4 py-3" placeholder="Username" />
            <input type="password" value={adminAuth.password} onChange={(e) => setAdminAuth({ ...adminAuth, password: e.target.value })} className="w-full rounded-2xl border border-slate-200 px-4 py-3" placeholder="Password" />
            <button onClick={handleAdminLogin} className="w-full rounded-2xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-3 font-semibold text-white">Login</button>
          </div>
        ) : (
          <div className="space-y-6">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              {adminStats ? [
                { label: "Today's Visits", value: adminStats.visits },
                { label: 'Average Duration', value: `${adminStats.avgDuration}s` },
                { label: 'Longest Visit', value: `${adminStats.longestVisit}s` },
                { label: 'Most Frequent User', value: adminStats.mostFrequentUser }
              ].map((item) => (
                <div key={item.label} className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
                  <p className="text-sm text-slate-500">{item.label}</p>
                  <p className="mt-1 text-xl font-semibold">{item.value}</p>
                </div>
              )) : null}
            </div>
            <div className="flex flex-wrap gap-3">
              <button onClick={resetSystem} className="rounded-2xl bg-rose-600 px-4 py-3 font-semibold text-white">Reset system</button>
              <button onClick={() => setAdminLoggedIn(false)} className="rounded-2xl bg-slate-600 px-4 py-3 font-semibold text-white">Logout</button>
              <button onClick={exportHistory} className="rounded-2xl bg-emerald-600 px-4 py-3 font-semibold text-white">Export history</button>
            </div>
            <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
              <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-700"><ShieldCheck size={16} /> Employee roster</div>
                <div className="mt-4 flex gap-3">
                  <input value={draftName} onChange={(e) => setDraftName(e.target.value)} className="flex-1 rounded-2xl border border-slate-200 px-4 py-3" placeholder="Add employee" />
                  <button onClick={handleAddEmployee} className="rounded-2xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-3 font-semibold text-white">Add</button>
                </div>
                <div className="mt-4 space-y-3">
                  {employees.map((employee) => (
                    <div key={employee.id} className="rounded-2xl border border-slate-200 bg-white p-3">
                      <div className="flex items-center justify-between gap-3">
                        {editingId === employee.id ? (
                          <input value={editName} onChange={(e) => setEditName(e.target.value)} className="flex-1 rounded-2xl border border-slate-200 px-3 py-2" />
                        ) : (
                          <div>
                            <p className="font-semibold text-slate-800">{employee.name}</p>
                            <p className={`text-sm ${employee.isActive ? 'text-emerald-600' : 'text-slate-500'}`}>{employee.isActive ? 'Active' : 'Disabled'}</p>
                          </div>
                        )}
                        <div className="flex flex-wrap gap-2">
                          {editingId === employee.id ? (
                            <>
                              <button onClick={() => handleEditEmployee(employee.id)} className="rounded-xl bg-emerald-600 px-3 py-2 text-sm font-semibold text-white">Save</button>
                              <button onClick={() => { setEditingId(null); setEditName(''); }} className="rounded-xl bg-slate-200 px-3 py-2 text-sm font-semibold text-slate-700">Cancel</button>
                            </>
                          ) : (
                            <>
                              <button onClick={() => { setEditingId(employee.id); setEditName(employee.name); }} className="rounded-xl bg-slate-100 px-3 py-2 text-sm font-semibold text-slate-700">Edit</button>
                              <button onClick={() => handleToggleEmployee(employee)} className={`rounded-xl px-3 py-2 text-sm font-semibold ${employee.isActive ? 'bg-amber-500 text-white' : 'bg-emerald-600 text-white'}`}>{employee.isActive ? 'Disable' : 'Enable'}</button>
                              <button onClick={() => handleDeleteEmployee(employee.id)} className="rounded-xl bg-rose-600 px-3 py-2 text-sm font-semibold text-white">Delete</button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-700"><FileText size={16} /> Reports</div>
                {state.reports && state.reports.length > 0 ? (
                  <div className="mt-3 space-y-3">
                    {state.reports.map((item, index) => (
                      <div key={`${item.employee}-${index}`} className="rounded-2xl border border-slate-200 bg-white p-3">
                        <div className="flex items-center justify-between text-sm font-medium text-slate-700">
                          <span>{item.employee}</span>
                          <span className="text-slate-500">{new Date(item.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
                        </div>
                        <p className="mt-2 text-sm text-slate-600">{item.report}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="mt-3 text-sm text-slate-500">No reports yet.</p>
                )}
              </div>
            </div>
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
                <h2 className="font-semibold">Current user</h2>
                <p className="mt-2 text-sm text-slate-600">{state.currentUser || 'None'}</p>
              </div>
              <div className="rounded-2xl border border-slate-100 bg-slate-50 p-4">
                <h2 className="font-semibold">Queue</h2>
                <p className="mt-2 text-sm text-slate-600">{state.queue.join(', ') || 'Empty'}</p>
              </div>
            </div>
          </div>
        )}
      </motion.div>
    </div>
  );
}

function KioskPage({ state, now, onTap }) {
  const activeEmployees = (state.activeEmployees || state.employees || []).filter((employee) => employee.isActive !== false);
  const isFree = !state.currentUser;
  const elapsedSeconds = state.currentUserSince ? Math.floor((now - new Date(state.currentUserSince).getTime()) / 1000) : 0;
  const currentTimeText = new Date(now).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' });
  const currentDateText = new Date(now).toLocaleDateString([], { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric' });

  const formatDuration = (seconds) => {
    const mins = String(Math.floor(seconds / 60)).padStart(2, '0');
    const secs = String(seconds % 60).padStart(2, '0');
    return `${mins}:${secs}`;
  };

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(34,197,94,0.2),_transparent_30%),linear-gradient(135deg,_#f0fdf4_0%,_#fef3c7_45%,_#eff6ff_100%)] p-3 text-slate-800 sm:p-4">
      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="mx-auto flex min-h-screen max-w-6xl flex-col rounded-[36px] border border-white/70 bg-white/70 p-4 shadow-[0_25px_80px_rgba(15,23,42,0.12)] backdrop-blur-xl sm:p-5">
        <header className="mb-4 rounded-[28px] border border-white/70 bg-gradient-to-r from-emerald-600 via-green-500 to-cyan-500 p-4 text-white shadow-lg">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="rounded-2xl bg-white/20 p-3"><DoorOpen size={26} /></div>
              <div>
                <h1 className="text-2xl font-semibold">🚻 Office Washroom</h1>
                <p className="text-sm text-emerald-50">Self-service kiosk for touch entry and exit</p>
              </div>
            </div>
            <div className="rounded-[20px] border border-white/30 bg-white/15 px-4 py-3 text-right">
              <p className="text-xs uppercase tracking-[0.25em] text-emerald-50">Current time</p>
              <p className="text-xl font-semibold">{currentTimeText}</p>
              <p className="text-sm text-emerald-50">{currentDateText}</p>
            </div>
          </div>
        </header>

        <main className="grid flex-1 gap-4 lg:grid-cols-[1.2fr_0.8fr]">
          <div className="space-y-4">
            <motion.section initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} className={`rounded-[28px] border border-white/70 p-5 shadow-[0_20px_45px_rgba(15,23,42,0.08)] ${isFree ? 'bg-gradient-to-br from-emerald-500 via-green-500 to-lime-400 text-white' : 'bg-gradient-to-br from-rose-500 via-red-500 to-orange-400 text-white'}`}>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-[0.25em] text-white/80">Washroom status</p>
                  <h2 className="mt-2 text-3xl font-semibold">{isFree ? 'FREE TO USE' : 'OCCUPIED'}</h2>
                  <p className="mt-3 text-base text-white/90">{isFree ? 'Tap your name to enter the washroom.' : 'The washroom is in use right now.'}</p>
                </div>
                <div className="rounded-2xl bg-white/20 p-3"><DoorOpen size={30} /></div>
              </div>
              {!isFree ? (
                <div className="mt-5 grid gap-3 sm:grid-cols-3">
                  <div className="rounded-2xl bg-white/20 p-3">
                    <p className="text-xs uppercase tracking-[0.2em] text-white/80">Current User</p>
                    <p className="mt-1 text-lg font-semibold">{state.currentUser}</p>
                  </div>
                  <div className="rounded-2xl bg-white/20 p-3">
                    <p className="text-xs uppercase tracking-[0.2em] text-white/80">Entry Time</p>
                    <p className="mt-1 text-lg font-semibold">{state.currentUserSince ? new Date(state.currentUserSince).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '—'}</p>
                  </div>
                  <div className="rounded-2xl bg-white/20 p-3">
                    <p className="text-xs uppercase tracking-[0.2em] text-white/80">Live Timer</p>
                    <p className="mt-1 text-lg font-semibold">{formatDuration(elapsedSeconds)}</p>
                  </div>
                </div>
              ) : null}
            </motion.section>

            <motion.section initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 }} className="rounded-[28px] border border-white/70 bg-white/80 p-4 shadow-[0_20px_45px_rgba(148,163,184,0.16)] backdrop-blur-xl">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-[0.2em] text-slate-500">Employee Buttons</p>
                  <h3 className="mt-1 text-lg font-semibold text-slate-800">Tap your name to enter or leave</h3>
                </div>
                <div className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-600">{activeEmployees.length} active</div>
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {activeEmployees.length === 0 ? (
                  <div className="col-span-full rounded-[24px] border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-sm text-slate-500">No active employees yet. Add them from the admin panel.</div>
                ) : activeEmployees.map((employee) => {
                  const isInside = state.currentUser === employee.name;
                  const isQueued = state.queue.includes(employee.name);
                  return (
                    <motion.button
                      key={employee.id}
                      whileTap={{ scale: 0.97 }}
                      onClick={() => onTap(employee.name)}
                      className={`min-h-[92px] rounded-[24px] border border-white/60 p-3 text-left shadow-sm transition ${isInside ? 'bg-gradient-to-br from-emerald-500 to-emerald-600 text-white' : isQueued ? 'bg-gradient-to-br from-amber-400 to-orange-500 text-white' : 'bg-gradient-to-br from-blue-600 to-cyan-500 text-white'}`}
                    >
                      <div className="flex items-center gap-3">
                        <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/20 text-base font-semibold">{employee.name.charAt(0).toUpperCase()}</div>
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold">{employee.name}</p>
                          <p className="mt-1 text-xs text-white/80">{isInside ? '✓ INSIDE' : isQueued ? 'Waiting' : 'Tap to enter'}</p>
                        </div>
                      </div>
                    </motion.button>
                  );
                })}
              </div>
            </motion.section>
          </div>

          <div className="space-y-4">
            <motion.section initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} className="rounded-[28px] border border-white/70 bg-white/80 p-4 shadow-[0_20px_45px_rgba(148,163,184,0.16)] backdrop-blur-xl">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-semibold uppercase tracking-[0.2em] text-slate-500">Waiting Queue</p>
                  <h3 className="mt-1 text-lg font-semibold text-slate-800">Live queue</h3>
                </div>
                <div className="rounded-full bg-blue-50 px-3 py-1 text-sm text-blue-600">{state.queue.length} waiting</div>
              </div>
              <div className="mt-4 space-y-3">
                <AnimatePresence mode="popLayout">
                  {state.queue.length === 0 ? (
                    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="rounded-[20px] border border-dashed border-slate-200 bg-slate-50 p-4 text-center text-sm text-slate-500">No one is waiting.</motion.div>
                  ) : state.queue.map((name, index) => (
                    <motion.div key={`${name}-${index}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} className="flex items-center justify-between rounded-[20px] border border-slate-100 bg-slate-50 p-3">
                      <div>
                        <p className="font-semibold text-slate-700">{name}</p>
                        <p className="text-sm text-slate-500">Queue position {index + 1}</p>
                      </div>
                      <div className="rounded-full bg-amber-100 px-3 py-1 text-sm font-medium text-amber-700">Waiting</div>
                    </motion.div>
                  ))}
                </AnimatePresence>
              </div>
            </motion.section>

            <motion.section initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 }} className="rounded-[28px] border border-white/70 bg-white/80 p-4 shadow-[0_20px_45px_rgba(148,163,184,0.16)] backdrop-blur-xl">
              <p className="text-sm font-semibold uppercase tracking-[0.2em] text-slate-500">Footer</p>
              <p className="mt-2 text-sm leading-6 text-slate-600">Tap your name once to enter the washroom and tap the same name again when leaving.</p>
              <div className="mt-3 rounded-[20px] bg-slate-50 p-3 text-sm text-slate-500">Powered by Office Washroom Queue Management System</div>
            </motion.section>
          </div>
        </main>
      </motion.div>
    </div>
  );
}

function ReportModal({ reportText, setReportText, onClose, onSubmit }) {
  return (
    <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 px-4">
      <motion.div initial={{ y: 20, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 20, opacity: 0 }} className="w-full max-w-lg rounded-[28px] border border-white/70 bg-white p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-lg font-semibold">Report a washroom issue</h3>
            <p className="text-sm text-slate-500">Let the next user know about a cleanliness or maintenance problem.</p>
          </div>
          <button onClick={onClose} className="rounded-full bg-slate-100 px-3 py-2 text-sm">Close</button>
        </div>
        <textarea value={reportText} onChange={(e) => setReportText(e.target.value)} placeholder="Describe the issue..." className="mt-4 min-h-[130px] w-full rounded-2xl border border-slate-200 p-3 outline-none" />
        <div className="mt-4 flex justify-end gap-3">
          <button onClick={onClose} className="rounded-2xl bg-slate-100 px-4 py-2 text-sm font-medium">Cancel</button>
          <button onClick={onSubmit} className="rounded-2xl bg-gradient-to-r from-blue-600 to-cyan-500 px-4 py-2 text-sm font-semibold text-white">Submit report</button>
        </div>
      </motion.div>
    </motion.div>
  );
}

export default App;
