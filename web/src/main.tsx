import './zodConfig.ts'; // ilk: paylaşılan şemalar kurulmadan önce zod eval'siz kipe alınır (katı CSP)
import '@fontsource-variable/archivo/wdth.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/data.css';
import './styles/canvas.css';
import './styles/chart.css';
import './styles/scenario.css';
import './styles/list.css';
import './styles/hospitals.css';
import './styles/exits.css';
import './styles/hospital-summary.css';
import './styles/allocation.css';
import './styles/budget.css';
import './styles/admin.css';
import './styles/shell.css';
import './styles/login.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.tsx';
import { ToastProvider } from './components/Toast.tsx';

// Önbellek yalnız bellekte (kalıcı depolayıcı yok): maaş verisi tarayıcı deposuna düşmez.
const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: 1 } },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </ToastProvider>
      </QueryClientProvider>
    </MotionConfig>
  </StrictMode>,
);
