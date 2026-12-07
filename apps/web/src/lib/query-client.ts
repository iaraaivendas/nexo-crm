import { QueryCache, QueryClient } from "@tanstack/react-query";
import { isApiError } from "./api.ts";

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error) => {
      // sessão expirou no meio do uso: volta para o login guardando a página
      if (
        isApiError(error) &&
        error.status === 401 &&
        !window.location.pathname.startsWith("/login")
      ) {
        const back = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.assign(`/login?redirect=${back}`);
      }
    },
  }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      retry: (count, error) => {
        if (isApiError(error) && error.status >= 400 && error.status < 500) return false;
        return count < 2;
      },
    },
    mutations: { retry: false },
  },
});
