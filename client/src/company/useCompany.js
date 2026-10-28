// The company of the division the user logged in to (Company Master): name, short name, address, GSTIN, logo …
// Used by the menu header and the prints. GET /api/company/current; cached, refreshed when the Company Master saves.
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';

export const COMPANY_QUERY = 'company-current';

export function useCompany() {
  const { user } = useAuth();
  const { data } = useQuery({
    queryKey: [COMPANY_QUERY, user?.divCode],
    queryFn: () => api.get('/company/current').then((r) => r.data),
    enabled: Boolean(user),
    staleTime: 10 * 60 * 1000,
  });
  return data ?? null;
}

/** One line of the company's address: address, city, state - PIN. */
export const companyAddress = (c) => [c?.address, c?.city, [c?.state, c?.pinCode].filter(Boolean).join(' - ')].filter(Boolean).join(', ');
