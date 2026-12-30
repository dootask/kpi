import { useCallback, useEffect, useMemo, useState } from "react";
import {
  useLocation,
  useNavigate,
  useSearchParams as useRouterSearchParams,
} from "react-router-dom";

const BASE_PATH = "/apps/asset-hub";
export const REFRESH_EVENT = "asset-hub:refresh";

function stripBase(url: string): string {
  if (url.startsWith(BASE_PATH + "/")) {
    return url.slice(BASE_PATH.length);
  }
  if (url === BASE_PATH) {
    return "/";
  }
  return url;
}

export function useRouter() {
  const navigate = useNavigate();

  const push = useCallback(
    (href: string, _options?: { scroll?: boolean }) => {
      navigate(stripBase(href));
    },
    [navigate],
  );

  const replace = useCallback(
    (href: string, _options?: { scroll?: boolean }) => {
      navigate(stripBase(href), { replace: true });
    },
    [navigate],
  );

  const back = useCallback(() => {
    navigate(-1);
  }, [navigate]);

  const refresh = useCallback(() => {
    window.dispatchEvent(new CustomEvent(REFRESH_EVENT));
  }, []);

  return useMemo(
    () => ({ push, replace, back, refresh }),
    [push, replace, back, refresh],
  );
}

export function usePathname(): string {
  const { pathname } = useLocation();
  return pathname;
}

export function useSearchParams(): URLSearchParams {
  const [params] = useRouterSearchParams();
  return params;
}

export function useRefreshCounter(): number {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const onRefresh = () => setTick((n) => n + 1);
    window.addEventListener(REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(REFRESH_EVENT, onRefresh);
  }, []);
  return tick;
}
