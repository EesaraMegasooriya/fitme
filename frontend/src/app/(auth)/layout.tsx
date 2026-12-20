import { Providers } from '../providers';
import { Logo } from '@/components/layout/Logo';

const LOOKS = ['jacket-camel-wool', 'tee-sage-garment-dyed', 'jeans-indigo-slim', 'sneakers-white-leather'];

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <Providers authed={false}>
      <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
        <aside className="relative hidden overflow-hidden bg-surface lg:block">
          <div className="absolute inset-0 grid grid-cols-2 gap-3 p-3">
            {LOOKS.map((l, i) => (
              <div key={l} className={`overflow-hidden rounded-2xl bg-card ${i % 2 ? 'mt-16' : ''}`}>
                <img src={`/api/catalog/images/${l}.webp`} alt="" className="h-full w-full object-cover opacity-95" />
              </div>
            ))}
          </div>
          <div className="absolute inset-0 bg-gradient-to-t from-[#1c1915]/70 via-[#1c1915]/10 to-transparent" />
          <div className="absolute inset-x-10 bottom-10 text-[#f8f6f1]">
            <p className="eyebrow !text-[#f8f6f1]/70">Your wardrobe, edited</p>
            <h2 className="mt-3 max-w-md font-display text-5xl leading-[1.02]">Every piece you own, ready to style.</h2>
            <p className="mt-4 max-w-sm text-sm text-[#f8f6f1]/80">Photograph your clothes, let FitMe lift them off the background, and compose outfits like a stylist.</p>
          </div>
        </aside>
        <main className="flex flex-col px-6 py-8 sm:px-12">
          <Logo />
          <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">{children}</div>
          <p className="text-center text-xs text-faint">Your photos stay private to your account.</p>
        </main>
      </div>
    </Providers>
  );
}
