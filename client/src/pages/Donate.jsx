import React, { useState } from "react";
import StripePaymentForm from "../components/StripePaymentForm";
import { Link } from "react-router-dom";
import api from "../api";


function Donate({ mode = "donation" }) {
  const sponsor = mode === "sponsor";
  const [note, setNote] = useState("");
  const [step, setStep] = useState(1); // 1=amount, 2=info, 3=payment, 4=done
  const [amount, setAmount] = useState("");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [error, setError] = useState("");

  const presetAmounts = sponsor ? [50, 500, 1000, 2500, 10000] : [5, 10, 25, 50];
  const word = sponsor ? "sponsorship" : "donation";

  const handleAmountSubmit = (e) => {
    e.preventDefault();
    const val = parseFloat(amount);
    if (!val || val < 1) {
      setError(`Minimum ${word} is $1`);
      return;
    }
    setError("");
    setStep(2);
  };

  const handleInfoSubmit = async (e) => {
    e.preventDefault();
    if (!email) return;
    setError("");
    try {
      const res = await api.post("/donations/create-intent", { amount: parseFloat(amount) });
      setClientSecret(res.data.clientSecret);
      setStep(3);
    } catch (err) {
      setError(err.response?.data?.error || "Error setting up payment");
    }
  };

  const handlePaymentSuccess = async (stripePaymentId) => {
    try {
      await api.post("/donations", {
        amount: parseFloat(amount),
        email,
        name,
        stripePaymentId,
        kind: mode,
        note,
      });
      setStep(4);
    } catch (err) {
      const msg = err.response?.data?.error || "Error recording donation";
      alert(msg);
      setError(msg);
    }
  };

  return (
    <div className="booking-container">
      <Link to="/" style={{ textDecoration: 'none', color: '#BA160C', display: 'inline-block', marginBottom: 16, fontSize: '1.1rem' }}>&larr; Back Home</Link>
      <h1>{sponsor ? "Sponsor a community sauna" : "Support Sauna Man"}</h1>
      <p style={{ color: "#aaa", marginBottom: 24 }}>
        {sponsor
          ? "Like what we're about? Every sponsorship goes back into the product and into creating more community experiences: more saunas, the legal help and permits to set up in more places, and more warm spots for people to connect. Sauna Man is a small business, so this isn't a tax-deductible donation."
          : "Your donation helps us keep the sauna fires burning!"}
      </p>

      {error && <p style={{ color: "#dc2626", marginBottom: 16 }}>{error}</p>}

      {step === 1 && (
        <form onSubmit={handleAmountSubmit}>
          <div className="form-group">
            <label>{sponsor ? "Sponsorship amount" : "Donation Amount"}</label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
              {presetAmounts.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={`btn ${amount === String(preset) ? "btn-primary" : "btn-secondary"}`}
                  onClick={() => setAmount(String(preset))}
                  style={{ flex: "1 1 30%" }}
                >
                  ${preset.toLocaleString()}
                </button>
              ))}
            </div>
            <input
              type="number"
              min="1"
              step="any"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="Or enter a custom amount"
            />
          </div>
          <button type="submit" className="btn btn-primary" style={{ width: "100%" }}>
            Continue
          </button>
        </form>
      )}

      {step === 2 && (
        <form onSubmit={handleInfoSubmit}>
          <div className="form-group">
            <label>Email Address</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="your@email.com"
              required
            />
          </div>
          <div className="form-group">
            <label>Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Your name"
            />
          </div>
          {sponsor && (
            <div className="form-group">
              <label>Note for AJ (optional)</label>
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="A club you'd love to see get a session?"
                maxLength={500}
              />
            </div>
          )}
          <button type="submit" className="btn btn-primary" style={{ width: "100%" }}>
            Continue to Payment
          </button>
        </form>
      )}

      {step === 3 && clientSecret && (
        <div>
          <h2>Payment — ${amount} {sponsor ? "Sponsorship" : "Donation"}</h2>
          <StripePaymentForm clientSecret={clientSecret} onSuccess={handlePaymentSuccess} onError={setError} buttonLabel={sponsor ? `Sponsor $${amount}` : `Donate $${amount}`} />
        </div>
      )}

      {step === 4 && (
        <div className="success-message">
          <h2>Thank You!</h2>
          <p style={{ marginTop: 16, color: "#aaa" }}>
            {sponsor ? `Your $${amount} sponsorship is in. It goes straight toward more saunas and more warm spots to connect. See you in the heat!` : `Your $${amount} donation has been received. We appreciate your support!`}
          </p>
        </div>
      )}
    </div>
  );
}

export default Donate;
