import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout.tsx';
import { About } from './pages/About.tsx';
import { AskPage } from './pages/AskPage.tsx';
import { BillPage } from './pages/BillPage.tsx';
import { ExamplePage } from './pages/ExamplePage.tsx';
import { Home } from './pages/Home.tsx';
import { NotFound } from './pages/NotFound.tsx';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Layout>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/ask" element={<AskPage />} />
          <Route path="/example/:slug" element={<ExamplePage />} />
          <Route path="/bill/:id" element={<BillPage />} />
          <Route path="/bill/:id/:tab" element={<BillPage />} />
          <Route path="/about" element={<About />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Layout>
    </BrowserRouter>
  </StrictMode>,
);
