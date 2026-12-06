import { ShieldCheck } from 'lucide-react'
import { useI18n } from '@/contexts/I18nContext'
import { Card, CardHeader, CardContent } from '@/components/ui/Card'

/** Plain-language privacy information (spec §24). */
export function PrivacyInfo() {
  const { t } = useI18n()
  const rows = [
    { label: t('privacy.what.title'), text: t('privacy.what.text') },
    { label: t('privacy.where.title'), text: t('privacy.where.text') },
    { label: t('privacy.stored.title'), text: t('privacy.stored.text') },
    { label: t('privacy.delete.title'), text: t('privacy.delete.text') },
    { label: t('privacy.limitations.title'), text: t('privacy.limitations.text') },
  ]
  return (
    <Card>
      <CardHeader title={t('privacy.title')} icon={<ShieldCheck size={20} aria-hidden="true" className="text-purple-deep" />} />
      <CardContent>
        <dl className="space-y-4">
          {rows.map((row) => (
            <div key={row.label}>
              <dt className="font-bold text-ink">{row.label}</dt>
              <dd className="mt-1 text-ink-soft leading-relaxed">{row.text}</dd>
            </div>
          ))}
        </dl>
      </CardContent>
    </Card>
  )
}
