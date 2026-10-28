// All Reports (REPORT → All Reports): every report this user may open, by category, with a search box.
// GET /api/reports (server/src/modules/reports; the list: shared/reportCatalog.js).
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Alert, Card, Col, Empty, Input, List, Row, Skeleton, Tag, Typography } from 'antd';
import {
  AccountBookOutlined, CarOutlined, FileTextOutlined, SafetyOutlined, ShopOutlined, TeamOutlined,
} from '@ant-design/icons';
import { api, errorMessage } from '../../api/client.js';

const ICONS = { booking: FileTextOutlined, operation: CarOutlined, delivery: ShopOutlined, billing: AccountBookOutlined, vendor: TeamOutlined, admin: SafetyOutlined };

export default function ReportsHubPage() {
  const [q, setQ] = useState('');
  const { data, isLoading, error } = useQuery({ queryKey: ['reports'], queryFn: () => api.get('/reports').then((r) => r.data) });
  const term = q.trim().toLowerCase();
  const shown = useMemo(() => (data?.reports ?? []).filter((r) => !term || `${r.title} ${r.description}`.toLowerCase().includes(term)), [data, term]);

  return (
    <Card className="page-card" title={<>Reports {data && <Tag style={{ marginLeft: 8 }}>{data.reports.length}</Tag>}</>}
      extra={<Input.Search allowClear placeholder="Find a report" style={{ width: 260 }} onChange={(e) => setQ(e.target.value)} />}>
      {error && <Alert type="error" showIcon message={errorMessage(error)} />}
      {isLoading && <Skeleton active />}
      {data && !shown.length && <Empty description={term ? 'No report matches' : 'You have no reports — ask the administrator for access'} />}
      <Row gutter={[16, 16]}>
        {(data?.categories ?? []).map((c) => {
          const list = shown.filter((r) => r.category === c.key);
          if (!list.length) return null;
          const Icon = ICONS[c.key] ?? FileTextOutlined;
          return (
            <Col key={c.key} xs={24} lg={12} xxl={8}>
              <Card size="small" style={{ height: '100%' }}
                title={<><Icon style={{ marginRight: 8 }} />{c.title} <Tag style={{ marginLeft: 6 }}>{list.length}</Tag></>}
                extra={<Typography.Text type="secondary" style={{ fontSize: 12 }}>{c.description}</Typography.Text>}>
                <List
                  size="small"
                  dataSource={list}
                  renderItem={(r) => (
                    <List.Item style={{ paddingInline: 4 }}>
                      <List.Item.Meta
                        title={<Link to={`/reports/${r.key}`}>{r.title}</Link>}
                        description={<span style={{ fontSize: 12 }}>{r.description}</span>} />
                    </List.Item>
                  )}
                />
              </Card>
            </Col>
          );
        })}
      </Row>
    </Card>
  );
}
