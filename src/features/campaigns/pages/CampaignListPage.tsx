import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Eye, Pencil, Trash2, Megaphone, Mail, X } from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { Card } from '@/components/ui/Card';
import { Select } from '@/components/ui/Select';
import { Spinner } from '@/components/ui/Spinner';
import { EmptyState } from '@/components/ui/EmptyState';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { Pagination } from '@/components/ui/Pagination';
import { useToast } from '@/components/ui/Toast';
import { usePermission } from '@/hooks/usePermission';
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '@/components/ui/Table';
import { formatDate } from '@/lib/formatters';
import { campaignsApi } from '../api/campaigns.api';

const PAGE_SIZE = 10;

const statusOptions = [
  { label: 'Draft', value: 'DRAFT' },
  { label: 'Scheduled', value: 'SCHEDULED' },
  { label: 'Sending', value: 'SENDING' },
  { label: 'Sent', value: 'SENT' },
  { label: 'Cancelled', value: 'CANCELLED' },
  { label: 'Failed', value: 'FAILED' },
];

export function CampaignListPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  // /campaigns/new (used for both create and edit) is itself route-gated on
  // campaigns.create, so both actions need the same check here.
  const canCreate = usePermission('campaigns.create');
  const canDelete = usePermission('campaigns.delete');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [previewCampaign, setPreviewCampaign] = useState<{ subject: string; htmlContent: string } | null>(null);

  const { data, isLoading, isError } = useQuery({
    queryKey: ['campaigns', { status, page }],
    queryFn: () =>
      campaignsApi
        .getCampaigns({ status: status || undefined, page, pageSize: PAGE_SIZE })
        .then((res) => res.data),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => campaignsApi.deleteCampaign(id),
    onSuccess: () => {
      toast({ title: 'Campaign deleted', variant: 'success' });
      queryClient.invalidateQueries({ queryKey: ['campaigns'] });
    },
    onError: (error: any) => {
      toast({
        title: 'Could not delete campaign',
        description: error?.response?.data?.message,
        variant: 'error',
      });
    },
  });

  const campaigns = data?.data ?? [];
  const meta = data?.meta;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Campaigns"
        subtitle="Create and manage outreach campaigns"
        actions={
          canCreate ? (
            <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => navigate('/campaigns/new')}>
              New Campaign
            </Button>
          ) : undefined
        }
      />

      <Card>
        <div className="flex items-center gap-3 border-b border-slate-100 p-4 sm:p-6">
          <div className="w-48">
            <Select
              placeholder="All statuses"
              options={statusOptions}
              value={status}
              onChange={(e) => {
                setStatus(e.target.value);
                setPage(1);
              }}
            />
          </div>
        </div>

        {isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner size="lg" className="text-indigo-600" />
          </div>
        ) : isError ? (
          <p className="py-16 text-center text-sm text-rose-600">Could not load campaigns.</p>
        ) : campaigns.length === 0 ? (
          <EmptyState
            icon={Megaphone}
            title="No campaigns yet"
            description={
              canCreate
                ? 'Create your first outreach campaign to get started.'
                : 'No campaigns have been created yet. Ask a Communications Manager or Administrator to create one.'
            }
            action={
              canCreate ? (
                <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => navigate('/campaigns/new')}>
                  New Campaign
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Subject</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Recipients</TableHead>
                  <TableHead>Created By</TableHead>
                  <TableHead>Date</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {campaigns.map((campaign) => (
                  <TableRow key={campaign.id}>
                    <TableCell>
                      <span className="font-medium text-slate-900">{campaign.name}</span>
                    </TableCell>
                    <TableCell>
                      <span className="text-slate-600">{campaign.subject}</span>
                    </TableCell>
                    <TableCell>
                      <StatusBadge status={campaign.status} type="campaign" />
                    </TableCell>
                    <TableCell>{(campaign._count?.recipients ?? 0).toLocaleString()}</TableCell>
                    <TableCell>
                      {campaign.createdBy
                        ? `${campaign.createdBy.firstName} ${campaign.createdBy.lastName}`
                        : '—'}
                    </TableCell>
                    <TableCell>{formatDate(campaign.sentAt ?? campaign.createdAt)}</TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1">
                        <Button
                          variant="ghost"
                          size="sm"
                          leftIcon={<Eye className="h-3.5 w-3.5" />}
                          onClick={() => navigate(`/campaigns/${campaign.id}/analytics`)}
                        >
                          View
                        </Button>
                        <Button
                          variant="ghost"
                          size="sm"
                          leftIcon={<Mail className="h-3.5 w-3.5" />}
                          onClick={() =>
                            setPreviewCampaign({
                              subject: campaign.subject,
                              htmlContent: campaign.htmlContent ?? '',
                            })
                          }
                        >
                          Preview
                        </Button>
                        {['DRAFT', 'SCHEDULED'].includes(campaign.status) && canCreate && (
                          <Button
                            variant="ghost"
                            size="sm"
                            leftIcon={<Pencil className="h-3.5 w-3.5" />}
                            onClick={() => navigate(`/campaigns/new?id=${campaign.id}`)}
                          >
                            Edit
                          </Button>
                        )}
                        {['DRAFT', 'CANCELLED', 'FAILED'].includes(campaign.status) && canDelete && (
                          <Button
                            variant="ghost"
                            size="sm"
                            leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                            onClick={() => setPendingDeleteId(campaign.id)}
                          >
                            Delete
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            {meta && meta.totalPages > 1 && (
              <div className="border-t border-slate-100 px-4 py-4 sm:px-6">
                <Pagination
                  currentPage={meta.page}
                  totalPages={meta.totalPages}
                  onPageChange={setPage}
                  totalItems={meta.total}
                  pageSize={meta.limit}
                />
              </div>
            )}
          </>
        )}
      </Card>

      <ConfirmDialog
        isOpen={pendingDeleteId !== null}
        onClose={() => setPendingDeleteId(null)}
        onConfirm={() => {
          if (pendingDeleteId) deleteMutation.mutate(pendingDeleteId);
        }}
        title="Delete campaign"
        message="This will permanently delete the campaign. This action cannot be undone."
        confirmText="Delete"
        variant="danger"
      />

      {/* Email preview modal — renders htmlContent in a sandboxed iframe */}
      {previewCampaign && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          onClick={() => setPreviewCampaign(null)}
        >
          <div
            className="relative flex h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
              <div>
                <p className="text-sm font-semibold text-slate-900">Email Preview</p>
                <p className="text-xs text-slate-500">Exactly as recipients see it &mdash; sample name shown</p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewCampaign(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-hidden bg-slate-100 p-4">
              <div className="h-full overflow-auto rounded-lg bg-white shadow-sm">
                <div className="border-b border-slate-200 px-4 py-2.5">
                  <p className="text-xs text-slate-500">
                    <span className="font-medium text-slate-700">Subject: </span>
                    {previewCampaign.subject}
                  </p>
                </div>
                <iframe
                  srcDoc={`<!DOCTYPE html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0;padding:24px;font-family:Georgia,serif;background:#f1f5f9}*{box-sizing:border-box}</style></head><body>${previewCampaign.htmlContent.replace(/\{\{firstName\}\}/g, 'Sarah')}</body></html>`}
                  sandbox="allow-same-origin"
                  title="Email preview"
                  className="h-full w-full"
                  style={{ minHeight: '600px', border: 'none' }}
                />
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
