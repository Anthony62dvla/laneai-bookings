import { Link } from "react-router-dom";
export default function Home() {
  return (
    <div className="center"><div className="card">
      <p className="demo-tag"><b>Lane AI</b> · Bookings</p>
      <h2>Booking for independent stylists</h2>
      <p className="muted">One link for your Instagram bio. Live availability, reminders, client cards and a waitlist. 0% commission.</p>
      <div className="btnrow"><Link className="btn primary" to="/signup">Create your free page</Link><Link className="btn" to="/login">Stylist login</Link></div>
    </div></div>
  );
}
