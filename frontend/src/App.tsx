import { BrowserRouter, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./components/auth/AuthProvider";
import {
  EntitledRoute,
  ProtectedRoute,
  PublicOnlyRoute,
  StudioHomeRedirect,
} from "./components/auth/RouteGuards";
import { AppShell } from "./components/layout/AppShell";
import { ToastProvider } from "./components/ui/ToastProvider";
import { AgentDetailPage } from "./pages/AgentDetailPage";
import { AgentsListPage } from "./pages/AgentsListPage";
import { ChannelsPage } from "./pages/ChannelsPage";
import { ConversationsPage } from "./pages/ConversationsPage";
import { KnowledgeDetailPage } from "./pages/KnowledgeDetailPage";
import { KnowledgePage } from "./pages/KnowledgePage";
import { LoginPage } from "./pages/LoginPage";
import { ModelsPage } from "./pages/ModelsPage";
import { SkillDetailPage } from "./pages/SkillDetailPage";
import { SkillsPage } from "./pages/SkillsPage";

export function App() {
  return (
    <ToastProvider>
      <BrowserRouter>
        <AuthProvider>
          <Routes>
            <Route element={<PublicOnlyRoute />}>
              <Route path="/login" element={<LoginPage />} />
            </Route>

            <Route element={<ProtectedRoute />}>
              <Route element={<AppShell />}>
                <Route index element={<StudioHomeRedirect />} />

                <Route element={<EntitledRoute entitlements="agents" />}>
                  <Route path="/agents" element={<AgentsListPage />} />
                  <Route path="/agents/:id" element={<AgentDetailPage />} />
                </Route>

                <Route element={<EntitledRoute entitlements="conversations" />}>
                  <Route path="/conversations" element={<ConversationsPage />} />
                </Route>

                <Route
                  element={
                    <EntitledRoute
                      entitlements={["channels_web", "channels_whatsapp"]}
                    />
                  }
                >
                  <Route path="/channels" element={<ChannelsPage />} />
                </Route>

                <Route element={<EntitledRoute entitlements="knowledge" />}>
                  <Route path="/knowledge" element={<KnowledgePage />} />
                  <Route
                    path="/knowledge/:sourceId"
                    element={<KnowledgeDetailPage />}
                  />
                </Route>

                <Route element={<EntitledRoute entitlements="skills" />}>
                  <Route path="/skills" element={<SkillsPage />} />
                  <Route path="/skills/:skillId" element={<SkillDetailPage />} />
                </Route>

                <Route element={<EntitledRoute entitlements="models" />}>
                  <Route path="/models" element={<ModelsPage />} />
                </Route>

                <Route path="*" element={<StudioHomeRedirect />} />
              </Route>
            </Route>
          </Routes>
        </AuthProvider>
      </BrowserRouter>
    </ToastProvider>
  );
}

export default App;
