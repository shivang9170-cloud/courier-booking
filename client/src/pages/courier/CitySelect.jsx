// City from the city master (search as you type), "+ New city" when it is not there — the booking's sender / receiver
// city and the manifest's destination. Value: the city code; label: the city's name for a value not searched yet.
import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { get } from '../../api/client.js';
import MasterSelect from '../../components/masters/MasterSelect.jsx';

export default function CitySelect({ value, onChange, label, id }) {
  const [q, setQ] = useState('');
  const { data: found = [], isFetching } = useQuery({
    queryKey: ['courier-cities', q], enabled: q.trim().length > 0, staleTime: 60_000, queryFn: () => get('/courier/cities', { q: q.trim() }),
  });
  const options = useMemo(() => {
    const map = new Map(found.map((o) => [o.value, o]));
    if (value && !map.has(value)) map.set(value, { value, label: label || value });
    return [...map.values()];
  }, [found, value, label]);
  return (
    <MasterSelect master="city" id={id} showSearch filterOption={false} onSearch={setQ} loading={isFetching} value={value || undefined} onChange={onChange}
      options={options} notFoundContent={null} onCreated={(row) => setQ(String(row.city_name ?? '').trim())} />
  );
}
