import { useEffect, useState } from "react";

const clock = (ms: number): string => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/** The running time of a test: `read` gives it in ms (0 until the first key). It redraws by itself once a second, not the lesson round it. */
export function TestClock({ read }: { read: () => number }) {
  const [text, setText] = useState(() => clock(read()));
  useEffect(() => {
    const show = () => setText(clock(read()));
    show();
    const timer = window.setInterval(show, 200);
    return () => window.clearInterval(timer);
  }, [read]);
  return <span className="kbar-value" role="timer">{text}</span>;
}
