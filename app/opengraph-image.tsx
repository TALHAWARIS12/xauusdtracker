import { ImageResponse } from "next/og";

export const alt = "XAUUSD Tracker — Live Gold Spot Price, Order Flow & Trade Signals";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "56px 64px",
          background: "linear-gradient(135deg, #06080F 0%, #0B0F1A 55%, #131A2B 100%)",
          color: "#FFFFFF",
          fontFamily: "system-ui, -apple-system, Segoe UI, sans-serif",
          position: "relative",
        }}
      >
        {/* Top brand bar */}
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <div
              style={{
                width: "48px",
                height: "48px",
                borderRadius: "14px",
                background: "linear-gradient(135deg, #FAE3A3 0%, #F2B93B 55%, #B87D12 100%)",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#06080F",
                fontWeight: 800,
                fontSize: "22px",
              }}
            >
              Au
            </div>
            <div style={{ display: "flex", fontSize: "28px", fontWeight: 800, letterSpacing: "-0.02em" }}>
              <span>XAUUSD</span>
              <span style={{ color: "#F7D06B", marginLeft: "8px" }}>Tracker</span>
            </div>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "10px",
              borderRadius: "999px",
              border: "1px solid rgba(52, 211, 153, 0.35)",
              background: "rgba(52, 211, 153, 0.1)",
              padding: "10px 20px",
              fontSize: "16px",
              fontWeight: 700,
              color: "#6EE7B7",
              letterSpacing: "0.08em",
            }}
          >
            <div
              style={{
                width: "10px",
                height: "10px",
                borderRadius: "999px",
                background: "#34D399",
              }}
            />
            LIVE MARKET ANALYTICS
          </div>
        </div>

        {/* Center headline */}
        <div style={{ display: "flex", flexDirection: "column", gap: "20px", maxWidth: "960px" }}>
          <div
            style={{
              fontSize: "62px",
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: "-0.03em",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <span>Trade Gold with</span>
            <span style={{ color: "#F2B93B" }}>Institutional Order Flow Clarity</span>
          </div>
          <div style={{ fontSize: "24px", color: "#A7B0BD", lineHeight: 1.45 }}>
            Real-time XAU/USD spot telemetry, buyer vs. seller volume pressure, L2 order book depth,
            liquidity pools, and rule-based trade signals.
          </div>
        </div>

        {/* Bottom footer bar */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid rgba(255, 255, 255, 0.08)",
            paddingTop: "24px",
            fontSize: "18px",
            color: "#94A3B8",
          }}
        >
          <div style={{ display: "flex", gap: "28px" }}>
            <span style={{ color: "#E2E8F0" }}>XAU/USD Live Spot</span>
            <span>•</span>
            <span style={{ color: "#E2E8F0" }}>Order Book Depth</span>
            <span>•</span>
            <span style={{ color: "#E2E8F0" }}>Liquidity Zones</span>
          </div>
          <div style={{ color: "#F7D06B", fontWeight: 700 }}>www.xauusdtracker.com</div>
        </div>
      </div>
    ),
    { ...size }
  );
}
