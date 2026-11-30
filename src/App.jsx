import { useEffect, useState } from "react";
import { BrowserRouter, Routes, Route, Navigate, useParams } from "react-router-dom";
import { supabase, configured } from "./lib/supabase";
import { Toaster, Spinner } from "./components/ui";
import Home from "./pages/Home";
import Booking from "./pages/Booking";
import Manage from "./pages/Manage";
import Review, { Stop } from "./pages/Review";
import Login from "./pages/Login";
import { isStandalone } from "./lib/install";
import Studio from "./pages/Studio";
import Admin from "./pages/Admin";
import Site from "./pages/Site";
import Signup from "./pages/Signup";
import { Privacy, Terms } from "./pages/Legal";

function useSession() {
  const [session, setSession] = useState(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  return session;
}

// /{booking link}/home: the stylist's salon page. Old links forward to the new one.
function SitePage() {
  const { slug } = useParams();
  return <Site key={slug} slug={slug.toLowerCase()} />;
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
        <Route path="/" element={isStandalone() ? <Navigate to="/studio" replace /> : <Home session={session} />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/login" element={<Login session={session} />} />
        <Route path="/studio" element={<Private session={session} next="/studio"><Studio session={session} /></Private>} />
        <Route path="/admin" element={<Private session={session} next="/admin"><Admin session={session} /></Private>} />
        <Route path="/signup" element={<Signup session={session} />} />
        <Route path="/b/:token" element={<Manage />} />
        <Route path="/b/:token/review" element={<Review />} />
        <Route path="/b/stop/:kind/:token" element={<Stop />} />
        <Route path="/:slug/home" element={<SitePage />} />
        <Route path="/:slug" element={<Booking />} />
      </Routes>
      <Toaster />
    </BrowserRouter>
  );
}
