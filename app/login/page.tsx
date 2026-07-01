"use client";
import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";

export default function Login() {
  const [email, setEmail]       = useState("");
  const [password, setPassword] = useState("");
  const [error, setError]       = useState("");
  const [loading, setLoading]   = useState(false);
  const router = useRouter();

  async function handleLogin() {
    if (!email || !password) { setError("Enter email and password"); return; }
    setLoading(true);
    setError("");
    const res = await signIn("credentials", {
      email,
      password,
      redirect: false,
    });
    setLoading(false);
    if (res?.ok) {
      router.push("/dashboard");
      router.refresh();
    } else {
      setError("Wrong email or password");
    }
  }

  return (
    <div style={{
      minHeight: "100vh", display: "flex", alignItems: "center",
      justifyContent: "center", background: "#f5f5f5",
    }}>
      <div style={{
        background: "#fff", borderRadius: 16, padding: "2.5rem",
        width: "100%", maxWidth: 400, boxShadow: "0 4px 24px rgba(0,0,0,0.08)",
      }}>
        <h1 style={{ fontSize: 24, fontWeight: 700, marginBottom: 4 }}>StockPad</h1>
        <p style={{ fontSize: 13, color: "#888", marginBottom: "2rem" }}>
          Refurbished Electronics Inventory
        </p>

        <div style={{ marginBottom: 16 }}>
          <label style={{ fontSize: 12, color: "#666", display: "block", marginBottom: 4 }}>
            Email
          </label>
          <input
            type="email"
            value={email}
            onChange={e => setEmail(e.target.value)}
            onKeyDown={e => e.key === "Enter" && handleLogin()}
            placeholder="raj@stockpad.com"
            style={{
              width: "100%", padding: "10px 12px", border: "1px solid #ddd",
              borderRadius: 8, fontSize: 14, boxSizing: "border-box" as const,
            }}
          />
        </div>

        <div style={{ marginBottom: 24 }}>
          <label style={{ fontSize: 12, color: "#666", display: "block", marginBottom: 4 }}>
            Password
          </label>
          <input
            type="password"
            value={password}
            onChange={e => setPassword(e.target.value)}
            onKeyDown={e => e.key === "Enter" && handleLogin()}
            placeholder="••••••••"
            style={{
              width: "100%", padding: "10px 12px", border: "1px solid #ddd",
              borderRadius: 8, fontSize: 14, boxSizing: "border-box" as const,
            }}
          />
        </div>

        {error && (
          <p style={{
            fontSize: 13, color: "#c62828", background: "#fdecea",
            padding: "8px 12px", borderRadius: 8, marginBottom: 16,
          }}>
            {error}
          </p>
        )}

        <button
          onClick={handleLogin}
          disabled={loading}
          style={{
            width: "100%", padding: "12px", background: "#000", color: "#fff",
            border: "none", borderRadius: 8, fontSize: 14, fontWeight: 700,
            cursor: "pointer",
          }}
        >
          {loading ? "Logging in..." : "Login"}
        </button>
      </div>
    </div>
  );
}