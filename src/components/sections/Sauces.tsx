
"use client";

import { useState, useEffect, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { LucideFlame, CalendarClock, X } from 'lucide-react';
import { useScrollReveal } from '@/hooks/useScrollReveal';
import { useCart } from '@/context/CartContext';
import { usePraznicnoObavestenje, PRAZNIK_NASLOV, PRAZNIK_TEKST } from '@/lib/praznici';

const SAUCES = {
    smokisa: {
        id: 'smokisa',
        name: 'Smokiša',
        subtitle: 'Dim koji greje',
        description: 'Smokiša je mekano dimljeni ljuti sos za sve koji vole roštilj vibru čak i kad nema roštilja. Blaga kiselina, puno paprike i topla ljutina koja greje, a ne ubija.',
        color: '#F59E0B',
        colorRgb: '245, 158, 11',
        image: '/sosevi/smokisa.webp',
        heat: 3,
        bestWith: 'burger, krompiriće, sendviče, jaja, roštilj.',
        volume: '120 ml',
        price: 750
    },
    congo: {
        id: 'congo',
        name: 'Čongo',
        subtitle: 'Voćniji, življi i ljući',
        description: 'Čongo je divlji brat iz ekipe – voćniji, življi i ljutiji. Citrusne note i ozbiljan šut kapsaicina za dane kad ti treba malo više buke u tanjiru.',
        color: '#EAB308',
        colorRgb: '234, 179, 8',
        image: '/sosevi/congo.webp',
        heat: 3,
        bestWith: 'tacos, piletinu, pizzu, testeninu, grilovano povrće.',
        volume: '120 ml',
        price: 800
    },
    bafalo: {
        id: 'bafalo',
        name: 'Bafalo',
        subtitle: 'Krilca ili ništa',
        description: 'Bafalo je naš domaći buffalo‑style sos: kremast, pikantan i pravljen da se lepi za krilca i prste. Puterasti ukus, sirće i čili spojeni u savršen haos za sve prženo.',
        color: '#EA580C',
        colorRgb: '234, 88, 12',
        image: '/sosevi/bafalo.webp',
        heat: 2,
        bestWith: 'pileća krilca, burger, onion rings, pržene krompiriće, sendviče.',
        volume: '120 ml',
        price: 850
    },
    trio: {
        id: 'trio',
        name: 'Trio Paket',
        subtitle: 'Sva tri zla',
        description: 'Zašto birati kad možeš da imaš sve? Sva tri jahača apokalipse u jednoj kutiji — Smokiša, Čongo i Bafalo. Savršen poklon za nekoga koga voliš (ili mrziš).',
        color: '#DC2626',
        colorRgb: '220, 38, 38',
        image: '/sosevi/trio.webp',
        heat: 0, // klijent: Trio paket bez vatrica (red „Ljutina" se ne prikazuje)
        bestWith: 'bukvalno sve. Od doručka do večere, od roštilja do pizze.',
        price: 1990,
        oldPrice: 2400
    }
};

interface SaucesProps {
    onSauceChange: (color: string) => void;
}

type SosKljuc = keyof typeof SAUCES;

// Link iz reklame bira sos: zloinaopako.com/?sos=congo#sosevi (parametar može da stigne i iza #)
function sosIzAdrese(): SosKljuc | null {
    const upitnik = location.hash.indexOf('?');
    const vrednost = new URLSearchParams(location.search).get('sos')
        || (upitnik !== -1 ? new URLSearchParams(location.hash.slice(upitnik + 1)).get('sos') : null)
        || '';
    const sos = vrednost.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    return Object.hasOwn(SAUCES, sos) ? sos as SosKljuc : null;
}
const bezPracenja = () => () => {};

export default function Sauces({ onSauceChange }: SaucesProps) {
    // Na serveru adresa nije poznata (null), pa je početni sos Smokiša; u pregledaču važi ?sos= dok kupac sam ne izabere drugi
    const izAdrese = useSyncExternalStore(bezPracenja, sosIzAdrese, () => null);
    const [izabran, setIzabran] = useState<SosKljuc | null>(null);
    const activeSauce = izabran ?? izAdrese ?? 'smokisa';
    const [isAnimating, setIsAnimating] = useState(false);

    // boja pozadine stranice prati sos iz linka
    useEffect(() => {
        if (izAdrese) onSauceChange(SAUCES[izAdrese].color);
    }, [izAdrese, onSauceChange]);

    // Link iz reklame bez # (?sos=congo) ili sa parametrima iza # (#sosevi?utm_…): pregledač sam ne skroluje do sekcije.
    // Ponovo i posle učitavanja slika iznad, da sekcija ne pobegne naniže.
    useEffect(() => {
        const hes = location.hash;
        if (hes === '#sosevi' || !(sosIzAdrese() || hes.startsWith('#sosevi'))) return;
        const doSekcije = () => document.getElementById('sosevi')?.scrollIntoView();
        doSekcije();
        window.addEventListener('load', doSekcije, { once: true });
        return () => window.removeEventListener('load', doSekcije);
    }, []);
    const [isZoomed, setIsZoomed] = useState(false);
    const { ref: sectionRef, isVisible } = useScrollReveal({ threshold: 0.1 });

    // Esc zatvara uvećanu sliku
    useEffect(() => {
        if (!isZoomed) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setIsZoomed(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [isZoomed]);
    const { addToCart, isInStock } = useCart();

    const handleSelect = (key: SosKljuc) => {
        if (key === activeSauce) return;
        setIsAnimating(true);
        setTimeout(() => {
            setIzabran(key);
            onSauceChange(SAUCES[key].color);
            setIsAnimating(false);
        }, 300);
    };

    const handleAddToCart = () => {
        const s = SAUCES[activeSauce];
        addToCart({
            id: s.id,
            name: s.name,
            image: s.image,
            price: s.price,
        });
    };

    const sauce = SAUCES[activeSauce];
    const isTrio = activeSauce === 'trio';
    const inStock = isInStock(sauce.id);
    const praznici = usePraznicnoObavestenje();

    return (
        <section
            ref={sectionRef}
            id="sosevi"
            className="w-full flex flex-col justify-center px-4 md:px-20 py-12 md:py-20 relative z-10 overflow-hidden transition-colors duration-700"
        >
            {/* Dynamic Ambient Background Glow */}
            <div
                className="absolute top-1/2 left-1/2 w-[80vw] h-[80vw] md:w-[800px] md:h-[800px] blur-[100px] md:blur-[120px] rounded-full -translate-y-1/2 -translate-x-1/2 -z-10 pointer-events-none mix-blend-screen animate-glow-pulse transition-all duration-700"
                style={{ backgroundColor: sauce.color, opacity: 0.3 }}
            />

            {/* Section Title */}
            <div className={`mb-4 md:mb-12 text-center reveal-hidden ${isVisible ? 'reveal-up' : ''}`}>
                <h2 className="text-3xl md:text-5xl font-black mb-2 tracking-tighter">
                    IZABERI SVOJ <br />
                    <span className="transition-colors duration-500" style={{ color: sauce.color }}>SOS.</span>
                </h2>
            </div>

            {/* Sauce Selector — Grid on mobile, flex on desktop */}
            <div className={`grid grid-cols-2 md:flex md:justify-center gap-2 mb-4 md:mb-16 reveal-hidden ${isVisible ? 'reveal-scale stagger-2' : ''}`}>
                {(Object.keys(SAUCES) as Array<SosKljuc>).map((key) => (
                    <button
                        key={key}
                        onClick={() => handleSelect(key)}
                        className={`
                            px-3 py-2.5 md:px-6 md:py-2 rounded-full font-bold text-xs md:text-sm tracking-wider md:tracking-widest uppercase transition-all duration-300 whitespace-nowrap
                            ${activeSauce === key
                                ? 'text-white scale-[1.02] md:scale-105'
                                : 'bg-white/5 text-gray-400 hover:text-white border border-white/10 hover:border-white/30'
                            }
                        `}
                        style={activeSauce === key ? {
                            backgroundColor: SAUCES[key].color,
                            boxShadow: `0 0 20px ${SAUCES[key].color}66`
                        } : {}}
                    >
                        {SAUCES[key].name}
                    </button>
                ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 md:gap-12 w-full max-w-7xl mx-auto items-center">
                {/* Visual Side (Image) */}
                <div className="order-1 md:order-2 flex justify-center h-[20vh] md:h-[60vh] relative">
                    <button
                        type="button"
                        onClick={() => setIsZoomed(true)}
                        aria-label={`Uvećaj sliku: ${sauce.name}`}
                        className="h-full max-w-full flex justify-center cursor-zoom-in"
                    >
                        <img
                            src={sauce.image}
                            alt={sauce.name}
                            className={`
                                h-full w-auto max-w-full object-contain drop-shadow-2xl transition-all duration-500 transform
                                ${isAnimating ? 'opacity-0 scale-75 rotate-6' : 'opacity-100 scale-100 rotate-0'}
                            `}
                            style={{
                                filter: isAnimating ? 'blur(8px)' : 'blur(0px)',
                                transition: 'all 0.5s cubic-bezier(0.16, 1, 0.3, 1)',
                            }}
                        />
                    </button>
                </div>

                {/* Info Side */}
                <div className="order-2 md:order-1 relative z-20">
                    <div
                        className={`flex flex-col transition-all duration-500 ${isAnimating ? 'opacity-0 translate-x-[-20px]' : 'opacity-100 translate-x-0'}`}
                        style={{ transition: 'all 0.5s cubic-bezier(0.16, 1, 0.3, 1)' }}
                    >
                        <div className={`order-1 flex items-baseline gap-3 mb-3 md:mb-6 reveal-hidden ${isVisible ? 'reveal-left stagger-3' : ''}`}>
                            <h3 className="text-3xl md:text-5xl font-black">{sauce.name}</h3>
                            <span className="text-base md:text-xl text-gray-400 font-normal">{sauce.subtitle}</span>
                        </div>

                        {/* Accent line in sauce color */}
                        <div
                            className={`order-2 w-12 md:w-16 h-1 mb-4 md:mb-8 ${isVisible ? 'animate-line-grow stagger-4' : 'scale-x-0'}`}
                            style={{ backgroundColor: sauce.color }}
                        />

                        <p className={`order-4 md:order-3 text-sm md:text-base text-gray-300 mb-6 md:mb-10 leading-relaxed font-light reveal-hidden ${isVisible ? 'reveal-left stagger-4' : ''}`}>
                            {sauce.description}
                        </p>

                        <div className={`order-5 md:order-4 grid grid-cols-2 gap-4 md:gap-8 md:mb-12 border-t border-white/10 pt-6 md:pt-8 reveal-hidden ${isVisible ? 'reveal-up stagger-5' : ''}`}>
                            {sauce.heat > 0 && (
                                <div>
                                    <span className="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Ljutina</span>
                                    <div className="flex gap-1">
                                        {Array.from({ length: 5 }).map((_, i) => (
                                            <LucideFlame
                                                key={i}
                                                size={18}
                                                fill={i < sauce.heat ? sauce.color : "none"}
                                                className={`transition-all duration-300 ${i < sauce.heat ? "scale-100" : "text-gray-800 scale-90"}`}
                                                style={{
                                                    color: i < sauce.heat ? sauce.color : undefined,
                                                    transitionDelay: `${i * 80}ms`
                                                }}
                                            />
                                        ))}
                                    </div>
                                </div>
                            )}
                            <div className={sauce.heat > 0 ? undefined : 'col-span-2'}>
                                <span className="block text-xs font-bold text-gray-500 uppercase tracking-widest mb-2">Najbolje uz</span>
                                <span className="text-white text-sm md:text-base">{sauce.bestWith}</span>
                            </div>
                        </div>

                        {/* Cena i dugme: na telefonu odmah ispod imena (kupac iz reklame ih vidi bez skrolovanja), na računaru na kraju */}
                        <div className="order-3 md:order-5 mb-6 md:mb-0">
                            <div className="flex items-center flex-wrap gap-x-3 gap-y-1.5 mb-3 md:mb-4">
                                {'oldPrice' in sauce && (
                                    <span className="text-gray-500 line-through text-base">{sauce.oldPrice.toLocaleString('sr-RS')} RSD</span>
                                )}
                                <span className="text-2xl md:text-3xl font-bold">{sauce.price.toLocaleString('sr-RS')} <span className="text-sm font-normal text-gray-500">RSD</span></span>
                                {'volume' in sauce && (
                                    <span className="text-sm font-semibold text-gray-200 bg-white/10 border border-white/15 px-2.5 py-0.5 rounded-full">
                                        {sauce.volume}
                                    </span>
                                )}
                                {!inStock && (
                                    <span className="text-xs font-bold text-amber-400 uppercase tracking-widest">Rok isporuke 7 dana · {isTrio ? 'sosevi se prave' : 'sos se pravi'}</span>
                                )}
                            </div>
                            <button
                                onClick={handleAddToCart}
                                className={`group w-full font-black text-base md:text-lg py-3.5 md:py-4 px-8 md:px-12 rounded-full transition-all flex items-center justify-center gap-2 reveal-hidden text-white hover:scale-105 ${isVisible ? 'reveal-scale stagger-6' : ''}`}
                                style={{
                                    backgroundColor: sauce.color,
                                    boxShadow: `0 0 30px ${sauce.color}44`
                                }}
                                onMouseEnter={(e) => {
                                    e.currentTarget.style.boxShadow = `0 0 40px ${sauce.color}88`;
                                }}
                                onMouseLeave={(e) => {
                                    e.currentTarget.style.boxShadow = `0 0 30px ${sauce.color}44`;
                                }}
                            >
                                {isTrio ? 'Naruči Sve' : 'Dodaj u korpu'}
                                <span className="text-xl transition-transform group-hover:translate-x-1">→</span>
                            </button>
                            {praznici && (
                                <div className="mt-3.5 flex items-start gap-2.5 rounded-xl bg-amber-500/10 border border-amber-400/30 px-3.5 py-2.5 text-left">
                                    <CalendarClock size={16} className="text-amber-400 shrink-0 mt-0.5" />
                                    <p className="text-xs md:text-sm text-amber-100/90 leading-snug">
                                        <strong className="text-amber-300">{PRAZNIK_NASLOV}.</strong> {PRAZNIK_TEKST}
                                    </p>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* Uvećana slika (portal u body da bude iznad menija) */}
            {isZoomed && createPortal(
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={sauce.name}
                    onClick={() => setIsZoomed(false)}
                    className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-md flex items-center justify-center p-4 cursor-zoom-out animate-fade-in"
                >
                    <img
                        src={sauce.image}
                        alt={sauce.name}
                        className="max-h-[90vh] max-w-full object-contain drop-shadow-2xl"
                    />
                    <button
                        type="button"
                        onClick={() => setIsZoomed(false)}
                        aria-label="Zatvori"
                        className="absolute top-4 right-4 p-2 text-gray-400 hover:text-white transition-colors"
                    >
                        <X size={28} />
                    </button>
                </div>,
                document.body
            )}
        </section>
    );
}
