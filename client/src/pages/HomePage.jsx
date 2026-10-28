// Home page of every login but the admin (the analytics dashboard is the admin's only): one big button per item of its
// menu, grouped as in the sidebar.
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Card, Col, Row, Skeleton, Typography } from 'antd';
import { api, errorMessage } from '../api/client.js';
import { useAuth } from '../auth/AuthContext.jsx';
import { resolveLegacyUrl } from '../routes/legacyRoutes.js';

/** the clickable items of one main menu: sub menus without children, and the children of the others */
const leaves = (main) => main.children.flatMap((s) => (s.children?.length ? s.children : [s]));

export default function HomePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  // same query as the sidebar (layout/AppLayout.jsx), so it comes from the cache
  const { data: tree = [], isLoading, error } = useQuery({ queryKey: ['menu'], queryFn: () => api.get('/menu').then((r) => r.data) });

  return (
    <div className="page-card">
      <Typography.Title level={4} style={{ marginTop: 0 }}>Welcome, {user.userName || user.userId}</Typography.Title>
      <Typography.Paragraph type="secondary">{user.divName} · FY {user.financialYear}</Typography.Paragraph>
      {error && <Alert type="error" showIcon message={errorMessage(error)} />}
      {isLoading ? <Skeleton active /> : (
        <Row gutter={[16, 16]}>
          {tree.map((main) => (
            <Col key={main.id} xs={24} md={12} xl={8}>
              <Card size="small" title={main.name}>
                <Row gutter={[8, 8]}>
                  {leaves(main).map((item) => (
                    <Col key={item.id} xs={12}>
                      <Button block size="large" style={{ whiteSpace: 'normal', height: 'auto', minHeight: 48 }}
                        onClick={() => navigate(resolveLegacyUrl(item.url) ?? '/')}>{item.name}</Button>
                    </Col>
                  ))}
                </Row>
              </Card>
            </Col>
          ))}
        </Row>
      )}
    </div>
  );
}
