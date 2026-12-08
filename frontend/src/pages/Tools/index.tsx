import { Link } from 'react-router-dom'
import { useI18n } from '@/contexts/I18nContext'
import { EVERYDAY_MODULES, FLAGSHIP_MODULES, type ModuleConfig } from '@/config/modules'
import { cn } from '@/utils/helpers'

function ToolCard({ module }: { module: ModuleConfig }) {
  const { t } = useI18n()
  return (
    <Link
      to={module.route}
      className="group card-surface p-6 flex flex-col gap-4 transition-transform hover:-translate-y-0.5 focus-within:-translate-y-0.5"
    >
      <span aria-hidden="true" className={cn('grid place-items-center w-14 h-14 rounded-2xl', module.tint.bg)}>
        <module.icon size={28} className="text-purple-deep" aria-hidden="true" />
      </span>
      <div>
        <h3 className="text-xl font-bold text-ink">{t(`modules.${module.id}.name`)}</h3>
        <p className="mt-1.5 text-ink-soft leading-relaxed">{t(`modules.${module.id}.description`)}</p>
      </div>
      <p className="mt-auto text-sm text-ink-soft leading-relaxed">{t(`modules.${module.id}.overview`)}</p>
    </Link>
  )
}

export default function Tools() {
  const { t } = useI18n()
  return (
    <div className="flex flex-col gap-8">
      <div>
        <h2 className="text-2xl font-extrabold text-ink">{t('tools.title')}</h2>
        <p className="mt-1 text-ink-soft">{t('tools.subtitle')}</p>
      </div>

      <section aria-labelledby="tools-flagship">
        <h3 id="tools-flagship" className="text-xl font-bold text-ink mb-4">
          {t('tools.flagship')}
        </h3>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FLAGSHIP_MODULES.map((mod) => (
            <ToolCard key={mod.id} module={mod} />
          ))}
        </div>
      </section>

      <section aria-labelledby="tools-everyday">
        <h3 id="tools-everyday" className="text-xl font-bold text-ink mb-4">
          {t('tools.everyday')}
        </h3>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {EVERYDAY_MODULES.map((mod) => (
            <ToolCard key={mod.id} module={mod} />
          ))}
        </div>
      </section>
    </div>
  )
}
