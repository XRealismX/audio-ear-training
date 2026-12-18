import { Link } from 'react-router-dom';
import { Headphones, Zap, Brain, Target, CheckCircle, ArrowRight } from 'lucide-react';
import { useAudioContext } from '../app/providers/AudioProvider';

export function Landing() {
  const { initialize, isInitializing, resume } = useAudioContext();

  const handleGetStarted = () => {
    if (!isInitializing) {
      // Construct audio synchronously inside the user gesture; no persisted
      // preferences need to be read before a first-time 48 kHz start.
      void initialize({ sampleRate: 48000, latencyHint: 'interactive' })
        .then(resume)
        .catch(console.error);
    }
  };

  const features = [
    {
      icon: Brain,
      title: 'Diagnostic Assessment',
      description:
        'Comprehensive hearing and skill evaluation across frequency, dynamics, spatial, temporal, and spectral domains.',
    },
    {
      icon: Target,
      title: 'Adaptive Training Path',
      description:
        'Personalized, non-linear curriculum that targets your weaknesses and aligns with your goals.',
    },
    {
      icon: Zap,
      title: 'Pro Audio Quality',
      description:
        '48kHz/24-bit native, 96kHz support, AudioWorklet + WASM DSP for DAW-accurate processing.',
    },
    {
      icon: Headphones,
      title: 'Interface & Headphone Calibration',
      description:
        'AutoEQ database matching, SPL calibration, REW import — accurate regardless of your gear.',
    },
    {
      icon: CheckCircle,
      title: 'Privacy-First, Local-Only',
      description:
        'All data stays in your browser (IndexedDB). Export/import anytime. No accounts required.',
    },
  ];

  return (
    <div className="min-h-screen flex flex-col">
      {/* Hero */}
      <section className="relative overflow-hidden py-20 lg:py-32 px-4">
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-from)_0%,_transparent_70%)] from-sky-900/20 via-transparent to-transparent" />
        <div className="relative max-w-5xl mx-auto text-center">
          <Headphones className="h-16 w-16 mx-auto text-sky-400 mb-6" aria-hidden="true" />
          <h1 className="text-4xl lg:text-6xl font-bold tracking-tight mb-6">
            Adaptive Ear Training
            <br />
            <span className="text-sky-400">for Audio Engineers</span>
          </h1>
          <p className="text-lg lg:text-xl text-slate-300 max-w-2xl mx-auto mb-10 leading-relaxed">
            Diagnose your hearing and skill level, then follow a personalized training path with
            generative exercises at professional audio quality.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link
              to="/onboarding"
              onClick={handleGetStarted}
              aria-busy={isInitializing}
              className="inline-flex items-center gap-2 px-8 py-3 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Zap className="h-5 w-5" aria-hidden="true" />
              {isInitializing ? 'Initializing...' : 'Start Free Assessment'}
              <ArrowRight className="h-5 w-5" aria-hidden="true" />
            </Link>
            <a
              href="#features"
              className="inline-flex items-center gap-2 px-8 py-3 bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold rounded-lg transition-colors border border-slate-700"
            >
              Learn More
            </a>
          </div>
        </div>
      </section>

      {/* Features */}
      <section id="features" className="py-20 px-4 bg-slate-900/50">
        <div className="max-w-6xl mx-auto">
          <h2 className="text-3xl font-bold text-center mb-12">Built for Engineers</h2>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-8">
            {features.map((feature) => (
              <article
                key={feature.title}
                className="bg-slate-900/50 border border-slate-800 rounded-xl p-6 hover:border-sky-900/50 transition-colors"
              >
                <div className="h-12 w-12 bg-sky-900/30 rounded-lg flex items-center justify-center mb-4">
                  <feature.icon className="h-6 w-6 text-sky-400" aria-hidden="true" />
                </div>
                <h3 className="text-xl font-semibold mb-2">{feature.title}</h3>
                <p className="text-slate-400 leading-relaxed">{feature.description}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      {/* Technical Details */}
      <section className="py-20 px-4">
        <div className="max-w-6xl mx-auto">
          <h2 className="text-3xl font-bold text-center mb-12">Technical Foundation</h2>
          <div className="grid md:grid-cols-3 gap-8">
            {[
              {
                title: 'Audio Engine',
                items: [
                  'AudioWorklet + WASM DSP',
                  'Sample-accurate scheduling',
                  '48kHz/24-bit native',
                  '96kHz support',
                  'Effect chain serialization',
                ],
              },
              {
                title: 'Calibration',
                items: [
                  'AutoEQ database (2000+ models)',
                  'SPL meter guided calibration',
                  'REW .frd/.txt import',
                  'Per-device profiles',
                  'Manual EQ override',
                ],
              },
              {
                title: 'Adaptive Algorithms',
                items: [
                  'QUEST (Bayesian staircase)',
                  '1-up/1-down staircase',
                  '2AFC/3AFC forced-choice',
                  'FSRS spaced repetition',
                  'Module-specific engines',
                ],
              },
            ].map((col) => (
              <div
                key={col.title}
                className="bg-slate-900/50 border border-slate-800 rounded-xl p-6"
              >
                <h3 className="text-lg font-semibold mb-4 flex items-center gap-2">
                  <span className="h-2 w-2 rounded-full bg-sky-400" />
                  {col.title}
                </h3>
                <ul className="space-y-2 text-slate-400 text-sm">
                  {col.items.map((item, j) => (
                    <li key={j} className="flex items-center gap-2">
                      <span className="h-1.5 w-1.5 rounded-full bg-slate-600" />
                      {item}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-20 px-4 bg-sky-900/20">
        <div className="max-w-2xl mx-auto text-center">
          <h2 className="text-3xl font-bold mb-4">Ready to Train Your Ears?</h2>
          <p className="text-slate-300 mb-8">
            Take the diagnostic assessment and start your personalized path today.
          </p>
          <Link
            to="/onboarding"
            onClick={handleGetStarted}
            aria-busy={isInitializing}
            className="inline-flex items-center gap-2 px-8 py-3 bg-sky-500 hover:bg-sky-600 text-slate-950 font-semibold rounded-lg transition-colors disabled:opacity-50"
          >
            Begin Assessment
            <ArrowRight className="h-5 w-5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* Footer */}
      <footer className="py-8 px-4 border-t border-slate-800">
        <div className="max-w-6xl mx-auto text-center text-slate-500 text-sm">
          <p>Local-first • Privacy-respecting • Open architecture</p>
          <p className="mt-1">Built for audio engineers, by audio engineers</p>
        </div>
      </footer>
    </div>
  );
}
