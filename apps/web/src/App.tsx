import { AppTopbar } from "./components/app-topbar.tsx";
import { FunilPage } from "./components/funil/funil-page.tsx";

export default function App() {
  return (
    <div className="flex h-dvh flex-col bg-white text-ink">
      <AppTopbar active="Funil" />
      <main className="flex min-h-0 flex-1 flex-col">
        <FunilPage />
      </main>
    </div>
  );
}
