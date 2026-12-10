import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/layout/AppShell";
import { ToastProvider } from "./components/ui/ToastProvider";
import { AgentDetailPage } from "./pages/AgentDetailPage";
import { AgentsListPage } from "./pages/AgentsListPage";
import { ChannelsPage } from "./pages/ChannelsPage";
import { ConversationsPage } from "./pages/ConversationsPage";
import { KnowledgeDetailPage } from "./pages/KnowledgeDetailPage";
import { KnowledgePage } from "./pages/KnowledgePage";
import { ModelsPage } from "./pages/ModelsPage";
import { SkillDetailPage } from "./pages/SkillDetailPage";
import { SkillsPage } from "./pages/SkillsPage";

export function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<AppShell />}>
            <Route index element={<Navigate to="/agents" replace />} />
            <Route path="/agents" element={<AgentsListPage />} />
            <Route path="/agents/:id" element={<AgentDetailPage />} />
            <Route path="/conversations" element={<ConversationsPage />} />
            <Route path="/channels" element={<ChannelsPage />} />
            <Route path="/knowledge" element={<KnowledgePage />} />
            <Route path="/knowledge/:sourceId" element={<KnowledgeDetailPage />} />
            <Route path="/skills" element={<SkillsPage />} />
            <Route path="/skills/:skillId" element={<SkillDetailPage />} />
            <Route path="/models" element={<ModelsPage />} />
            <Route path="*" element={<Navigate to="/agents" replace />} />
          </Route>
        </Routes>
      </BrowserRouter>
    </ToastProvider>
  );
}

export default App;
