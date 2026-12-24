import React, { useState } from "react";
import StripePaymentForm from "../components/StripePaymentForm";
import { Link } from "react-router-dom";
import api from "../api";

const PRESETS = [250, 500, 750, 1000];

function GiftCards() {
  const [step, setStep] = useState(1);
  const [amount, setAmount] = useState("250");
  const [f, setF] = useState({ name: "", email: "", recipientName: "", recipientEmail: "", message: "" });
  const [clientSecret, setClientSecret] = useState("");
  const [card, setCard] = useState(null);
  const [error, setError] = useState("");
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const toInfo = (e) => {
    e.preventDefault();
    const v = Math.round(Number(amount));
    if (!v || v < 25 || v > 2000) return setError("Gift cards are $25 to $2,000");
    setAmount(String(v)); setError(""); setStep(2);
  };
  const toPay = async (e) => {
    e.preventDefault();
    setError("");
    try {
      const res = await api.post("/gift-cards/create-intent", { amount: Number(amount) });
      setClientSecret(res.data.clientSecret); setStep(3);
    } catch (err) { setError(err.response?.data?.error || "Error setting up payment"); }
  };
  const paid = async (stripePaymentId) => {
    try {
      const res = await api.post("/gift-cards", { ...f, stripePaymentId });
      setCard(res.data); setStep(4);
    } catch (err) { setError(err.response?.data?.error || "Error issuing gift card"); }
  };

  return (
    <div className="booking-container">
      <Link to="/" style={{ textDecoration: "none", color: "#BA160C", display: "inline-block", marginBottom: 16, fontSize: "1.1rem" }}>&larr; Back Home</Link>
      <h1>Give the gift of heat</h1>
      <p style={{ color: "#aaa", marginBottom: 24 }}>
        A Sauna Man gift card toward a private sauna and cold plunge session. We email it right away, and it never expires.
      </p>
      {error && <p style={{ color: "#dc2626", marginBottom: 16 }}>{error}</p>}

      {step === 1 && (
        <form onSubmit={toInfo}>
          <div className="form-group">
            <label>Gift card amount</label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
              {PRESETS.map((p) => (
                <button key={p} type="button" className={`btn ${amount === String(p) ? "btn-primary" : "btn-secondary"}`} onClick={() => setAmount(String(p))} style={{ flex: "1 1 40%" }}>${p.toLocaleString()}</button>
              ))}
            </div>
            <input type="number" min="25" max="2000" step="1" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Or enter a custom amount" />
          </div>
          <button type="submit" className="btn btn-primary" style={{ width: "100%" }}>Continue</button>
        </form>
      )}

      {step === 2 && (
        <form onSubmit={toPay}>
          <div className="form-group"><label>Your name</label><input type="text" value={f.name} onChange={set("name")} required /></div>
          <div className="form-group"><label>Your email</label><input type="email" value={f.email} onChange={set("email")} required /></div>
          <div className="form-group"><label>Recipient's name</label><input type="text" value={f.recipientName} onChange={set("recipientName")} /></div>
          <div className="form-group"><label>Recipient's email (leave blank to send it to yourself)</label><input type="email" value={f.recipientEmail} onChange={set("recipientEmail")} /></div>
          <div className="form-group"><label>Personal note (optional)</label><input type="text" maxLength={500} value={f.message} onChange={set("message")} placeholder="Happy birthday! Sweat it out." /></div>
          <button type="submit" className="btn btn-primary" style={{ width: "100%" }}>Continue to payment</button>
        </form>
      )}

      {step === 3 && clientSecret && (
        <div>
          <h2>Payment — ${amount} gift card</h2>
          <StripePaymentForm clientSecret={clientSecret} onSuccess={paid} onError={setError} buttonLabel={`Buy $${amount} gift card`} />
        </div>
      )}

      {step === 4 && card && (
        <div className="success-message">
          <h2>Gift card sent!</h2>
          <p style={{ marginTop: 16, color: "#aaa" }}>
            Your ${card.amount} gift card code is <strong>{card.code}</strong>. {f.recipientEmail ? `We emailed it to ${f.recipientEmail} and sent you a copy.` : "We emailed it to you."}
          </p>
        </div>
      )}
    </div>
  );
}

export default GiftCards;
