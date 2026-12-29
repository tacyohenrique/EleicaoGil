import { useEffect, useState } from "react";
import { BrowserRouter, Navigate, NavLink, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { api } from "./api/client";

import Urna from "./pages/urna/Urna";
import { guardarSessao, lerSessao, type SessaoDaUrna } from "./pages/urna/sessao";
import AdminLogin from "./pages/admin/Login";
import AdminTurmas from "./pages/admin/Turmas";
import AdminApuracao from "./pages/admin/Apuracao";
import AdminZerar from "./pages/admin/Zerar";
import AdminBranding from "./pages/admin/Branding";
import { adminEntrou } from "./pages/admin/sessao";
import AlunoLogin from "./pages/aluno/AlunoLogin";
import AlunoPanel from "./pages/aluno/AlunoPanel";

function Header() {
  const naAdministracao = useLocation().pathname.startsWith("/admin/") && adminEntrou();
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  useEffect(() => {
    const atualizar = (event: Event) => setLogoUrl((event as CustomEvent<string | null>).detail);
    window.addEventListener("logo-atualizada", atualizar);
    api<{ logoUrl?: string | null }>("/public/branding")
      .then(({ logoUrl }) => {
        if (!logoUrl) return;
        // Só troca o quadrado azul quando a imagem existe e já carregou
        const imagem = new Image();
        imagem.onload = () => setLogoUrl(logoUrl);
        imagem.src = logoUrl;
      })
      .catch(() => {});
    return () => window.removeEventListener("logo-atualizada", atualizar);
  }, []);

  return (
    <header className="header">
      <div className="header-linha">
        <div className="brand">
          {logoUrl ? (
            <img src={logoUrl} alt="" className="logo" />
          ) : (
            <div className="logo placeholder" aria-hidden />
          )}
          <div className="title">Eleição</div>
        </div>

        <nav className="nav" aria-label="Principal">
          <NavLink to="/urna">Urna</NavLink>
          <NavLink to="/aluno/login">Aluno</NavLink>
          <NavLink to={naAdministracao ? "/admin/turmas" : "/admin/login"} className={naAdministracao ? "active" : undefined}>
            Admin
          </NavLink>
        </nav>
      </div>

      {naAdministracao && (
        <nav className="nav nav-admin" aria-label="Administração">
          <NavLink to="/admin/turmas">Turmas</NavLink>
          <NavLink to="/admin/apuracao">Apuração</NavLink>
          <NavLink to="/admin/branding">Logo</NavLink>
          <NavLink to="/admin/zerar">Zerar</NavLink>
        </nav>
      )}
    </header>
  );
}

function RequireAdmin() {
  return adminEntrou() ? <Outlet /> : <Navigate to="/admin/login" replace />;
}

export default function App() {
  const [sessaoDaUrna, setSessao] = useState(lerSessao);

  function mudarSessao(sessao: SessaoDaUrna | null) {
    guardarSessao(sessao);
    setSessao(sessao);
  }

  // Com a urna liberada, nenhum outro endereço abre nesta aba. Só o PIN do mesário sai daqui.
  const presa = Boolean(sessaoDaUrna);

  return (
    <BrowserRouter>
      {!presa && <Header />}
      <Routes>
        <Route path="/urna" element={<Urna sessao={sessaoDaUrna} onSessao={mudarSessao} />} />

        {!presa && (
          <>
            <Route path="/aluno/login" element={<AlunoLogin />} />
            <Route path="/aluno/painel" element={<AlunoPanel />} />

            <Route path="/admin/login" element={<AdminLogin />} />
            <Route element={<RequireAdmin />}>
              <Route path="/admin/turmas" element={<AdminTurmas />} />
              <Route path="/admin/apuracao" element={<AdminApuracao />} />
              <Route path="/admin/branding" element={<AdminBranding />} />
              <Route path="/admin/zerar" element={<AdminZerar />} />
            </Route>
          </>
        )}

        <Route path="*" element={<Navigate to="/urna" replace />} />
      </Routes>
      {!presa && (
        <footer className="footer">
          Desenvolvido pela Coordenação do Curso Técnico em Desenvolvimento de Sistemas
        </footer>
      )}
    </BrowserRouter>
  );
}
