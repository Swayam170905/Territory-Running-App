import { useCallback, useEffect, useState } from 'react';
import { useAuth } from '../auth/context.jsx';
import { useResource } from '../pages/use-resource.js';
import { sortGear } from './format.js';

// All gear with derived mileage. `items` is a local copy so screens can update it after a change.
export function useGear() {
  const { auth } = useAuth();
  const load = useCallback(() => auth.api.request('/api/me/gear'), [auth]), data = useResource(load);
  const [items, setItems] = useState(null);
  useEffect(() => { if (data.value) setItems(sortGear(data.value.gear || [])); }, [data.value]);
  return { ...data, items, setItems };
}
