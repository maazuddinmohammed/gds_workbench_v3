// The prototype's icons (v2's outline set), drawn by v2's stylesheet. Only the ones the pages use.

const paths = {
  collapse: <><rect x="3" y="3" width="18" height="18" rx="2.5" /><path d="M9 3v18" /><path d="m16 9-3 3 3 3" /></>,
  home: <><path d="m3.5 10.5 8.5-7 8.5 7" /><path d="M5.5 9.25V20h13V9.25M9.5 20v-6h5v6" /></>,
  metadata: <><ellipse cx="12" cy="5.5" rx="7.5" ry="3" /><path d="M4.5 5.5v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-6" /><path d="M4.5 11.5v6c0 1.66 3.36 3 7.5 3s7.5-1.34 7.5-3v-6" /></>,
  access: <><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z" /><path d="m8.5 12 2.5 2.5 4.5-5" /></>,
  projects: <><path d="m12 3 8 4.25-8 4.25-8-4.25L12 3Z" /><path d="m4 12 8 4.25L20 12M4 16.75 12 21l8-4.25" /></>,
  changes: <><path d="M7 3.5h7.5L19 8v12.5H7z" /><path d="M14.5 3.5V8H19" /><path d="M10 12.5h6M13 9.75v5.5M10 17.5h6" /></>,
  prompts: <><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4v8Z" /><path d="m8 9 2 2-2 2M13 13h3" /></>,
  refresh: <path d="M20 7v5h-5M4 17v-5h5M5.5 8a7 7 0 0 1 11.7-3L20 8M4 16l2.8 3A7 7 0 0 0 18.5 16" />,
  lock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3" /></>,
  unlock: <><rect x="5" y="10" width="14" height="11" rx="2" /><path d="M8 10V7a4 4 0 0 1 7.5-2M12 14v3" /></>,
  left: <path d="m15 6-6 6 6 6" />,
  right: <path d="m9 6 6 6-6 6" />,
  search: <><circle cx="11" cy="11" r="6" /><path d="m16 16 4 4" /></>,
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24">
      {paths[name]}
    </svg>
  );
}

// The small marks inside the step circles of the ribbon.
export const MARKS = {
  complete: <svg viewBox="0 0 16 16"><path d="m4 8 2.5 2.5L12 5" /></svg>,
  failed: <svg viewBox="0 0 16 16"><path d="M8 4v4M8 11v.2" /></svg>,
  waiting: <svg viewBox="0 0 16 16"><path d="M8 4.5V8l2.2 1.4" /></svg>,
};

export const LOGO = (
  <svg className="brand-mark" width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
    <path fill="currentColor" fillRule="evenodd" d="M30 16a14 14 0 1 1-28 0 14 14 0 0 1 28 0ZM16 7 9 23l7-3.8 7 3.8-7-16Z" />
  </svg>
);
