import { reportCsv } from '@gk/core';
import { t } from '@/lib/i18n';
import { apiError, handleApiError } from '@/server/api';
import { currentUser } from '@/server/auth';
import { loadReport, readReportParams } from '@/server/reports';
import { adminContext } from '@/server/services';

export const dynamic = 'force-dynamic';

/** CSV download of an admin report (same parameters as /admin/reports; `reports.read`). */
export async function GET(req: Request) {
  try {
    const user = await currentUser();
    if (!user) return apiError(401, 'unauthenticated');
    const params = readReportParams(Object.fromEntries(new URL(req.url).searchParams));
    const report = await loadReport(await adminContext(user), params);
    const labels: Record<string, string> = { ...t.reports.columns };
    for (const c of report.columns)
      if (c.kind === 'paise') labels[c.key] = `${labels[c.key] ?? c.key} (Rs)`;
    const name =
      params.kind === 'stock' || params.kind === 'dead'
        ? `gurukulam-${params.kind}-${new Date().toISOString().slice(0, 10)}`
        : `gurukulam-${params.kind}${params.kind === 'sales' ? `-${params.group}` : ''}-${params.from}-to-${params.to}`;
    return new Response(reportCsv(report, labels), {
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${name}.csv"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (e) {
    return handleApiError(e);
  }
}
