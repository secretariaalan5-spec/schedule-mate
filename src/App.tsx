import { lazy, Suspense } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import Index from "./pages/Index.tsx";
import NotFound from "./pages/NotFound.tsx";
import PublicUnitImplanon from "./pages/PublicUnitImplanon.tsx";
import ErrorBoundary from "./components/ErrorBoundary.tsx";

const MobilePreview = import.meta.env.DEV
  ? lazy(() => import("./pages/MobilePreview.tsx"))
  : null;

const MeuLogin = import.meta.env.DEV
  ? lazy(() => import("./pages/MeuLogin.tsx"))
  : null;

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
      // Surface errors via state instead of throwing during render
      throwOnError: false,
    },
    mutations: {
      throwOnError: false,
    },
  },
});

const App = () => (
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner position="top-center" />

        <BrowserRouter>
          <ErrorBoundary>
            <Routes>
              <Route path="/" element={<Index />} />
              <Route path="/implanon/:unitSlug/:unitToken" element={<PublicUnitImplanon />} />
              <Route path="/implanon/:unitSlug" element={<PublicUnitImplanon />} />
              {MobilePreview && (
                <Route
                  path="/preview-mobile"
                  element={
                    <Suspense fallback={<div className="min-h-screen bg-slate-900" />}>
                      <MobilePreview />
                    </Suspense>
                  }
                />
              )}
              {MeuLogin && (
                <Route
                  path="/meu-login"
                  element={
                    <Suspense fallback={<div className="min-h-screen bg-background" />}>
                      <MeuLogin />
                    </Suspense>
                  }
                />
              )}
              {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
              <Route path="*" element={<NotFound />} />
            </Routes>
          </ErrorBoundary>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
