import "./app/styles";
import { AppPages } from "./app/AppPages";
import { AppShell } from "./app/AppShell";
import { useAppModel } from "./app/useAppModel";
import { BuildDiagnostics } from "./components/BuildDiagnostics";
export default function App() {
  const model = useAppModel();
  if (model.loading) {
    const { error, reload, setNotice } = model;

    return (
      <div className="loading" role="status">
        {error || "Opening your catalogue…"}
        {error && <BuildDiagnostics />}
        {error && (
          <button
            onClick={() => {
              void reload().catch((e) => setNotice(String(e)));
            }}
          >
            Try again
          </button>
        )}
      </div>
    );
  }
  return (
    <AppShell model={model}>
      <AppPages model={model} />
    </AppShell>
  );
}
