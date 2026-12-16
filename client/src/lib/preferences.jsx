import { createContext, useContext, useEffect, useState } from 'react';

const Preferences = createContext(null);
export const navigationScales = [85, 100, 115, 130];
const defaults = { goal: 0, rewards: true, comments:true, animations:true, riko: true, reduce: false, navigationScale: 100 };

export function PreferencesProvider({ userId, children }) {
  const key = 'myfiszki:settings:' + userId;
  const [values, set] = useState(() => {
    try { return { ...defaults, ...JSON.parse(localStorage.getItem(key)) }; }
    catch { return defaults; }
  });
  const [localOnly, warn] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('reduce', values.reduce);
    return () => root.classList.remove('reduce');
  }, [values.reduce]);
  useEffect(() => {
    const root = document.documentElement;
    const scale = navigationScales.includes(values.navigationScale) ? values.navigationScale : 100;
    root.style.setProperty('--nav-scale', scale / 100);
    return () => root.style.removeProperty('--nav-scale');
  }, [values.navigationScale]);
  function update(patch) {
    const next = { ...values, ...patch };
    set(next);
    try { localStorage.setItem(key, JSON.stringify(next)); warn(false); }
    catch { warn(true); }
  }
  return <Preferences.Provider value={{ ...values, update, localOnly }}>{children}</Preferences.Provider>;
}

export const usePreferences = () => useContext(Preferences);
