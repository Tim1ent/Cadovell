import { useEffect, useRef, useState } from "react";

// Project the earth's vertical onto the device x/y axes (W3C Z-X-Y rotation).
// Ignore flat poses and use different thresholds for entering/leaving a pose.
export function classifyGravityPose(beta, gamma, previous = null) {
  if (!Number.isFinite(beta) || !Number.isFinite(gamma)) return null;
  const b = (beta * Math.PI) / 180,
    g = (gamma * Math.PI) / 180;
  const x = Math.abs(Math.cos(b) * Math.sin(g)),
    y = Math.abs(Math.sin(b));
  if (Math.hypot(x, y) < 0.38) return null;
  if (x > y * 1.35) return "landscape";
  if (y > x * 1.35) return "portrait";
  return previous;
}

export function useGravityOrientation() {
  const [enabled, setEnabled] = useState(false),
    [status, setStatus] = useState("off"),
    [orientation, setOrientation] = useState(null);
  const token = useRef(0);
  useEffect(
    () => () => {
      token.current++;
    },
    [],
  );
  useEffect(() => {
    if (!enabled) return;
    let candidate = null,
      since = 0,
      lastSwitch = -Infinity,
      current = null,
      received = false;
    const timeout = setTimeout(() => {
      if (!received) {
        setStatus("unavailable");
        setEnabled(false);
      }
    }, 6500);
    const onOrientation = (event) => {
      if (document.hidden) return;
      if (!Number.isFinite(event.beta) || !Number.isFinite(event.gamma)) return;
      if (!received) {
        received = true;
        clearTimeout(timeout);
        setStatus("active");
      }
      const next = classifyGravityPose(event.beta, event.gamma, current);
      if (!next) { candidate = null; since = 0; return; }
      const now = performance.now();
      if (candidate !== next) {
        candidate = next;
        since = now;
        return;
      }
      if (next !== current && now - since >= 240 && now - lastSwitch >= 700) {
        current = next;
        lastSwitch = now;
        setOrientation(next);
      }
    };
    addEventListener("deviceorientation", onOrientation);
    return () => {
      clearTimeout(timeout);
      removeEventListener("deviceorientation", onOrientation);
    };
  }, [enabled]);
  function disable() {
    token.current++;
    setEnabled(false);
    setStatus("off");
    setOrientation(null);
  }
  async function enable() {
    const request = ++token.current;
    if (!window.isSecureContext) {
      setStatus("insecure");
      return;
    }
    const Sensor = window.DeviceOrientationEvent;
    if (!Sensor) {
      setStatus("unsupported");
      return;
    }
    setStatus("requesting");
    try {
      // Call directly in the click gesture; Safari requires transient activation.
      const permission =
        typeof Sensor.requestPermission === "function"
          ? await Sensor.requestPermission()
          : "granted";
      if (token.current !== request) return;
      if (permission !== "granted") {
        setStatus("denied");
        return;
      }
      setOrientation(null);
      setStatus("waiting");
      setEnabled(true);
    } catch {
      if (token.current === request) setStatus("denied");
    }
  }
  return { enabled, status, orientation, enable, disable };
}
