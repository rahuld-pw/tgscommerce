import { packAheadBoard, type PackBag } from '@gk/core';
import { Badge, Card, CardTitle } from '@gk/ui';
import { gradeLabel } from '@gk/validators';
import { packPreorderAction, unpackPreorderAction } from '@/app/actions/pack-ahead';
import { AdminForm } from '@/components/admin/admin-form';
import { PrintButton } from '@/components/panel/print-button';
import { format, t } from '@/lib/i18n';
import { orNotFound, pageStore } from '@/server/admin-page';
import { classesReady } from '@/server/classes';

const P = t.packAhead;

function BagState({ bag }: { bag: PackBag }) {
  if (bag.pack) return <Badge tone="success">{P.isPacked}</Badge>;
  return bag.ready ? (
    <Badge tone="info">{P.ready}</Badge>
  ) : (
    <Badge tone="warning">{P.waitingStock}</Badge>
  );
}

/** Pack ahead for pre-orders (D-170): pick list and one bag per pre-order. */
export default async function PackAheadPage({ params }: PageProps<'/store/[loc]/pack-ahead'>) {
  await classesReady();
  const { loc } = await params;
  const { ctx } = await pageStore();
  const board = await orNotFound(packAheadBoard(ctx, loc));
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">{P.title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-ink-500">{P.intro}</p>
          <p className="mt-2 text-sm font-medium" data-testid="pack-totals">
            {format(P.totals, board.totals)}
          </p>
        </div>
        {board.lists.length > 0 && <PrintButton label={P.print} />}
      </div>
      {board.lists.length === 0 ? (
        <Card>
          <p className="text-sm text-ink-500">{P.none}</p>
        </Card>
      ) : (
        <div className="space-y-6" data-print-area>
          {board.lists.map((l) => (
            <Card
              key={l.booklistId}
              className="space-y-4 print:shadow-none"
              data-testid="pack-list"
            >
              <CardTitle>
                {l.title} · {gradeLabel(l.grade)} · {l.academicYear}
              </CardTitle>
              <section>
                <h2 className="mb-2 text-sm font-semibold">{P.pickList}</h2>
                <div className="overflow-x-auto">
                  <table data-testid="pick-list">
                    <thead>
                      <tr>
                        <th>{P.item}</th>
                        <th>{P.toPack}</th>
                        <th>{P.packed}</th>
                        <th>{P.free}</th>
                        <th>{P.short}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {l.pick.map((x) => (
                        <tr key={x.skuId}>
                          <td>
                            {x.title} <span className="text-xs text-ink-500">{x.skuCode}</span>
                          </td>
                          <td>{x.toPack}</td>
                          <td>{x.packed}</td>
                          <td>{x.free}</td>
                          <td className={x.short ? 'font-semibold text-danger' : ''}>
                            {x.short || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
              <section>
                <h2 className="mb-2 text-sm font-semibold">{P.bags}</h2>
                <ul className="grid gap-3 md:grid-cols-2 print:grid-cols-2">
                  {l.bags.map((b) => (
                    <li
                      key={b.preorderId}
                      data-testid="pack-bag"
                      className="break-inside-avoid rounded-2xl border border-ink-200 p-3 text-sm"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold">
                            {b.childName ?? b.parentName}
                            {b.childName && (
                              <span className="font-normal text-ink-500"> · {b.parentName}</span>
                            )}
                            {b.phoneHint && (
                              <span className="font-normal text-ink-500"> {b.phoneHint}</span>
                            )}
                          </p>
                          <p className="text-xs text-ink-500">
                            {b.pack ? b.pack.packNo : '—'}
                            {b.status === 'notified' ? ` · ${P.notified}` : ''}
                          </p>
                        </div>
                        <BagState bag={b} />
                      </div>
                      <ul className="mt-2 space-y-0.5">
                        {b.items.map((i) => (
                          <li key={i.skuId} className="flex justify-between gap-2">
                            <span>
                              <span className="mr-1 hidden print:inline">☐</span>
                              {i.title}
                            </span>
                            <span className={!b.pack && i.free < i.quantity ? 'text-danger' : ''}>
                              × {i.quantity}
                            </span>
                          </li>
                        ))}
                      </ul>
                      <div className="mt-2 print:hidden">
                        {b.pack ? (
                          <AdminForm
                            action={unpackPreorderAction.bind(null, loc, b.preorderId)}
                            submitLabel={P.unpack}
                            variant="secondary"
                          />
                        ) : b.ready ? (
                          <AdminForm
                            action={packPreorderAction.bind(null, loc, b.preorderId)}
                            submitLabel={P.pack}
                          />
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
