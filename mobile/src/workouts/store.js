import { useSyncExternalStore } from 'react';
import { createLocalStore } from '../platform/local-store.js';
import { LIMITS, validateTemplate } from './model.js';

// Saved interval templates on this phone (localStorage, same pattern as runs/prefs.js). Invalid entries are dropped on read.
const newId = () => `w-${(globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random()}`).replace(/[^a-z0-9-]/gi, '').toLowerCase().slice(0, 30)}`;
function sanitize(value) {
  const list = Array.isArray(value?.templates) ? value.templates : [];
  const out = [], seen = new Set();
  for (const raw of list) {
    const checked = validateTemplate(raw);
    if (!checked.value?.id || seen.has(checked.value.id)) continue;
    seen.add(checked.value.id);
    out.push({ ...checked.value, updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : null });
    if (out.length >= LIMITS.maxTemplates) break;
  }
  return { templates: out };
}
export const workoutStore = createLocalStore({ key: 'tr.workouts.v1', sanitize });
export const useWorkouts = (store = workoutStore) => useSyncExternalStore(store.subscribe, store.get).templates;
export const findWorkout = (id, store = workoutStore) => store.get().templates.find(t => t.id === id) || null;

// Creates or updates one template. Returns { template } or { errors }.
export function saveWorkout(input, store = workoutStore) {
  const checked = validateTemplate(input);
  if (checked.errors) return { errors: checked.errors };
  const list = store.get().templates, id = checked.value.id && list.some(t => t.id === checked.value.id) ? checked.value.id : newId();
  if (!list.some(t => t.id === id) && list.length >= LIMITS.maxTemplates) return { errors: { name: `You can keep ${LIMITS.maxTemplates} workouts. Delete one first.` } };
  const template = { ...checked.value, id, updatedAt: new Date().toISOString() };
  store.save({ templates: list.some(t => t.id === id) ? list.map(t => (t.id === id ? template : t)) : [template, ...list] });
  return { template };
}
export function deleteWorkout(id, store = workoutStore) { store.save({ templates: store.get().templates.filter(t => t.id !== id) }); }
