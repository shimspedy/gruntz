'use client'
import { PublicShell } from '../PublicShell'

export default function PrivacyPage() {
  return (
    <PublicShell title="Nutrition privacy">
      <article className="space-y-5 text-[0.9375rem]">
        <section><h2 className="font-semibold mb-1">Your food diary</h2>
          <p>Your diary, recipes, nutrition targets and supplements belong to the active Gruntz profile. A local copy lets you log offline. Your diary syncs with your signed-in Gruntz account. Gruntz uses that profile’s training log alongside nutrition. Changing profiles changes the diary you see.</p>
        </section>
        <section><h2 className="font-semibold mb-1">Online features</h2>
          <p>The bundled food catalogue and food diary work offline. Online food searches and barcode lookups can send the search terms or barcode to a food database. Loading a product image contacts its provider. With your permission, Gruntz sends the meal photo, nutrition label, or meal description you submit to its AI service for analysis. You can turn this off in Nutrition settings. Review suggested foods and portions before saving them.</p>
        </section>
        <section><h2 className="font-semibold mb-1">Backups</h2>
          <p>In Nutrition settings, open Privacy and data to export the diary or save a nutrition backup. Keep a backup before clearing this app’s data or changing devices. A backup contains personal information and should be stored somewhere private.</p>
        </section>
      </article>
    </PublicShell>
  )
}
