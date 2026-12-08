import { useMemo } from 'react';
import { useLocation, useNavigate } from 'react-router';
import type { MatrixSelection } from '@/core';
import type { ActionPath } from '@/solutions';
import { formatStudyQuery, parseStudyQuery } from './urlState';

export function useStudyUrl() {
  const { search } = useLocation();
  const navigate = useNavigate();
  const query = useMemo(() => parseStudyQuery(search), [search]);

  return {
    query,
    /** Pushes history, so the back button walks back up the tree. */
    setPath: (path: ActionPath) => {
      void navigate({ search: formatStudyQuery({ ...query, path }) });
    },
    /** Replaces, so narrowing the matrix doesn't bury the tree walk in history entries. */
    setSelection: (selection: MatrixSelection) => {
      void navigate({ search: formatStudyQuery({ ...query, selection }) }, { replace: true });
    },
  };
}
