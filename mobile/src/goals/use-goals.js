import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/context.jsx';
import { useResource } from '../pages/use-resource.js';
import { sortGoals } from './format.js';

// Active goals with progress. `items` is a local copy so screens can update it optimistically.
export function useGoals() {
  const { auth } = useAuth();
  const load = useCallback(() => auth.api.request('/api/me/goals?limit=50'), [auth]), data = useResource(load);
  const [items, setItems] = useState(null);
  useEffect(() => { if (data.value) setItems(sortGoals(data.value.goals || [])); }, [data.value]);
  return { ...data, items, setItems };
}
