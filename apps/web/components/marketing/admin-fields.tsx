import { istDateTime } from '@gk/pricing';
import { Label } from '@gk/ui';
import { Check, Field, Grid, Select } from '@/components/admin/fields';
import { t } from '@/lib/i18n';

type Option = { value: string; label: string };
const m = () => t.marketing;
const opts = <K extends string>(labels: Record<K, string>): Option[] =>
  (Object.entries(labels) as [K, string][]).map(([value, label]) => ({ value, label }));
const ist = (d: Date | null | undefined) => (d ? istDateTime(d) : '');

/** Live / scheduled / ended / off, for list badges. */
export function marketingState(
  r: { active: boolean; startsAt: Date | null; endsAt: Date | null },
  now: Date,
): { label: string; tone: 'success' | 'info' | 'neutral' | 'warning' } {
  if (!r.active) return { label: m().off, tone: 'warning' };
  if (r.startsAt && r.startsAt > now) return { label: m().scheduled, tone: 'info' };
  if (r.endsAt && r.endsAt <= now) return { label: m().ended, tone: 'neutral' };
  return { label: m().live, tone: 'success' };
}

function TextArea({
  name,
  label,
  defaultValue,
}: {
  name: string;
  label: string;
  defaultValue?: string | null;
}) {
  return (
    <div className="space-y-1.5 sm:col-span-2">
      <Label htmlFor={`f-${name}`}>{label}</Label>
      <textarea
        id={`f-${name}`}
        name={name}
        rows={3}
        defaultValue={defaultValue ?? ''}
        className="w-full"
      />
    </div>
  );
}

function ImageField({ current, url }: { current: string | null | undefined; url: string | null }) {
  return (
    <div className="space-y-2 sm:col-span-2">
      <Label htmlFor="f-image">{m().field.image}</Label>
      {url && (
        // eslint-disable-next-line @next/next/no-img-element -- admin preview of an uploaded file
        <img
          src={url}
          alt=""
          className="h-28 w-auto rounded-xl object-cover ring-1 ring-ink-300/60"
        />
      )}
      <input
        id="f-image"
        name="image"
        type="file"
        accept="image/jpeg,image/png,image/webp,image/avif"
      />
      <p className="text-xs text-ink-500">{m().field.imageHint}</p>
      {current && (
        <>
          <input type="hidden" name="currentImageKey" value={current} />
          <Check name="removeImage" label={m().field.removeImage} />
        </>
      )}
    </div>
  );
}

function WindowFields({ startsAt, endsAt }: { startsAt?: Date | null; endsAt?: Date | null }) {
  return (
    <>
      <Field
        name="startsAt"
        label={m().field.startsAt}
        type="datetime-local"
        defaultValue={ist(startsAt)}
        hint={m().field.windowHint}
      />
      <Field
        name="endsAt"
        label={m().field.endsAt}
        type="datetime-local"
        defaultValue={ist(endsAt)}
      />
    </>
  );
}

export interface SlideValues {
  id?: string;
  title?: string;
  subtitle?: string | null;
  badge?: string | null;
  ctaLabel?: string | null;
  link?: string;
  imageKey?: string | null;
  theme?: string;
  offerCampaignId?: string | null;
  productId?: string | null;
  sort?: number;
  active?: boolean;
  startsAt?: Date | null;
  endsAt?: Date | null;
}

export function SlideFields({
  v,
  imageUrl,
  products,
  campaigns,
}: {
  v?: SlideValues;
  imageUrl: string | null;
  products: Option[];
  campaigns: Option[];
}) {
  const f = m().field;
  return (
    <>
      {v?.id && <input type="hidden" name="id" value={v.id} />}
      <Grid>
        <Field name="title" label={f.title} defaultValue={v?.title} required />
        <Field name="badge" label={f.badge} defaultValue={v?.badge} />
        <TextArea name="subtitle" label={f.subtitle} defaultValue={v?.subtitle} />
        <Field
          name="ctaLabel"
          label={f.ctaLabel}
          defaultValue={v?.ctaLabel}
          placeholder={m().shop.shopNow}
        />
        <Field
          name="link"
          label={f.link}
          defaultValue={v?.link ?? '/'}
          hint={f.linkHint}
          required
        />
        <Select
          name="theme"
          label={f.theme}
          defaultValue={v?.theme ?? 'brand'}
          options={opts(m().themes)}
        />
        <Field name="sort" label={f.sort} type="number" defaultValue={v?.sort ?? 0} />
        <Select
          name="offerCampaignId"
          label={f.offer}
          defaultValue={v?.offerCampaignId ?? ''}
          options={[{ value: '', label: f.noOffer }, ...campaigns]}
        />
        <Select
          name="productId"
          label={f.product}
          defaultValue={v?.productId ?? ''}
          options={[{ value: '', label: f.noProduct }, ...products]}
        />
        <WindowFields startsAt={v?.startsAt} endsAt={v?.endsAt} />
        <ImageField current={v?.imageKey} url={imageUrl} />
      </Grid>
      <Check name="active" label={f.active} defaultChecked={v?.active ?? true} />
    </>
  );
}

export interface PopupValues {
  id?: string;
  name?: string;
  title?: string;
  body?: string | null;
  imageKey?: string | null;
  ctaLabel?: string | null;
  link?: string | null;
  couponCode?: string | null;
  productId?: string | null;
  theme?: string;
  trigger?: string;
  delaySeconds?: number;
  frequency?: string;
  audience?: string;
  pages?: string;
  priority?: number;
  active?: boolean;
  startsAt?: Date | null;
  endsAt?: Date | null;
}

export function PopupFields({
  v,
  imageUrl,
  products,
}: {
  v?: PopupValues;
  imageUrl: string | null;
  products: Option[];
}) {
  const f = m().field;
  return (
    <>
      {v?.id && <input type="hidden" name="id" value={v.id} />}
      <Grid>
        <Field name="name" label={f.name} defaultValue={v?.name} required />
        <Field name="title" label={f.title} defaultValue={v?.title} required />
        <TextArea name="body" label={f.body} defaultValue={v?.body} />
        <Field
          name="couponCode"
          label={f.couponCode}
          defaultValue={v?.couponCode}
          hint={f.couponHint}
        />
        <Select
          name="productId"
          label={f.product}
          defaultValue={v?.productId ?? ''}
          options={[{ value: '', label: f.noProduct }, ...products]}
        />
        <Field name="ctaLabel" label={f.ctaLabel} defaultValue={v?.ctaLabel} />
        <Field name="link" label={f.link} defaultValue={v?.link} hint={f.linkHint} />
        <Select
          name="theme"
          label={f.theme}
          defaultValue={v?.theme ?? 'brand'}
          options={opts(m().themes)}
        />
        <Field name="priority" label={f.priority} type="number" defaultValue={v?.priority ?? 0} />
        <Select
          name="trigger"
          label={f.trigger}
          defaultValue={v?.trigger ?? 'delay'}
          options={opts(m().triggers)}
        />
        <Field
          name="delaySeconds"
          label={f.delaySeconds}
          type="number"
          defaultValue={v?.delaySeconds ?? 4}
        />
        <Select
          name="frequency"
          label={f.frequency}
          defaultValue={v?.frequency ?? 'daily'}
          options={opts(m().frequencies)}
        />
        <Select
          name="audience"
          label={f.audience}
          defaultValue={v?.audience ?? 'all'}
          options={opts(m().audiences)}
        />
        <Select
          name="pages"
          label={f.pages}
          defaultValue={v?.pages ?? 'home'}
          options={opts(m().pageOptions)}
        />
        <WindowFields startsAt={v?.startsAt} endsAt={v?.endsAt} />
        <ImageField current={v?.imageKey} url={imageUrl} />
      </Grid>
      <Check name="active" label={f.active} defaultChecked={v?.active ?? false} />
    </>
  );
}
