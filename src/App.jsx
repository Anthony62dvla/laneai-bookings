import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { supabase, configured } from "./lib/supabase";
import { Toaster, Spinner } from "./components/ui";
import Home from "./pages/Home";
import Booking from "./pages/Booking";
import Manage from "./pages/Manage";
import Login from "./pages/Login";
import Studio from "./pages/Studio";
import Admin from "./pages/Admin";
import Emvee from "./pages/Emvee";

function useSession() {
  const [session, setSession] = useState(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  return session;
}

function Private({ session, children, next }) {
  if (session === undefined) return <Spinner />;
  if (!session) return <Navigate to={`/login?next=${next}`} replace />;
  return children;
}

export default function App() {
  if (!configured) return <div className="center"><div className="card"><h2>Setup needed</h2><p className="muted">Set SUPABASE_URL and SUPABASE_ANON_KEY on the server.</p></div></div>;
  return <AppInner />;
}
function AppInner() {
  const session = useSession();
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/login" element={<Login />} />
        <Route path="/studio" element={<Private session={session} next="/studio"><Studio session={session} /></Private>} />
        <Route path="/admin" element={<Private session={session} next="/admin"><Admin session={session} /></Private>} />
        <Route path="/emvee" element={<Emvee />} />
        <Route path="/b/:token" element={<Manage />} />
        <Route path="/:slug" element={<Booking />} />
      </Routes>
      <Toaster />
    </BrowserRouter>
  );
}
