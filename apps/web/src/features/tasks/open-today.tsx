import { Navigate, useLocation } from 'react-router';

/** Opens the list of today, and keeps the rest of the address. */
export function OpenToday() {
  const { search, hash } = useLocation();
  return <Navigate to={{ pathname: 'today', search, hash }} replace />;
}
