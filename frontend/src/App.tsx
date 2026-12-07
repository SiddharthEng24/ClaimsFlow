import { BrowserRouter, Route, Routes } from 'react-router-dom'
import { AdjusterLayout, MemberLayout } from './components/shell/layouts'
import { LoginPage } from './pages/LoginPage'
import { NoAccessPage } from './pages/NoAccessPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { ReviewQueuePage } from './pages/adjuster/ReviewQueuePage'
import { FileClaimPage } from './pages/member/FileClaimPage'
import { MyClaimsPage } from './pages/member/MyClaimsPage'
import { RequireAuth, RequireRole, RoleHome } from './routes/guards'
import { paths } from './routes/paths'

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path={paths.login} element={<LoginPage />} />

        <Route element={<RequireAuth />}>
          <Route index element={<RoleHome />} />
          <Route path={paths.noAccess} element={<NoAccessPage />} />

          <Route element={<RequireRole role="member" />}>
            <Route element={<MemberLayout />}>
              <Route path="/member" element={<RoleHome />} />
              <Route path={paths.member.claims} element={<MyClaimsPage />} />
              <Route path={paths.member.fileClaim} element={<FileClaimPage />} />
            </Route>
          </Route>

          <Route element={<RequireRole role="adjuster" />}>
            <Route element={<AdjusterLayout />}>
              <Route path="/adjuster" element={<RoleHome />} />
              <Route path={paths.adjuster.queue} element={<ReviewQueuePage />} />
            </Route>
          </Route>
        </Route>

        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </BrowserRouter>
  )
}
