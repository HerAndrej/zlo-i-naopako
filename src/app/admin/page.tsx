"use client";

import { useEffect, useState, useCallback, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { PRODUCTS } from '@/lib/products';
import {
    LucideFlame,
    LogOut,
    Package,
    TrendingUp,
    Users,
    Trophy,
    Search,
    RefreshCw,
    ChevronDown,
    ChevronUp,
    MapPin,
    Phone,
    Clock,
    Loader2,
    Plus,
    Minus,
    Check,
    Boxes,
} from 'lucide-react';

interface OrderItem {
    product_name: string;
    product_id: string;
    quantity: number;
    unit_price: number;
    total_price: number;
}

interface Order {
    id: string;
    customer_name: string;
    customer_phone: string;
    customer_city: string;
    customer_address: string;
    total_amount: number;
    status: string;
    created_at: string;
    updated_at: string;
    stock_deducted_at: string | null;
    utm_source: string | null;
    utm_medium: string | null;
    utm_campaign: string | null;
    utm_content: string | null;
    fbclid: string | null;
    referrer: string | null;
    landing_at: string | null;
    items: OrderItem[];
}

type BottleId = 'smokisa' | 'congo' | 'bafalo';
const BOTTLE_IDS: BottleId[] = ['smokisa', 'congo', 'bafalo'];
const BOTTLE_LABELS: Record<BottleId, string> = {
    smokisa: 'Smokiša',
    congo: 'Čongo',
    bafalo: 'Bafalo',
};

interface BottleCounts {
    smokisa: number;
    congo: number;
    bafalo: number;
}

// Razlaže stavke porudžbine na fizičke bočice (Trio Paket = po 1 od svakog sosa)
function orderBottles(items: OrderItem[]): BottleCounts {
    const counts: BottleCounts = { smokisa: 0, congo: 0, bafalo: 0 };
    for (const item of items) {
        if (item.product_id === 'trio') {
            counts.smokisa += item.quantity;
            counts.congo += item.quantity;
            counts.bafalo += item.quantity;
        } else if (item.product_id === 'smokisa' || item.product_id === 'congo' || item.product_id === 'bafalo') {
            counts[item.product_id] += item.quantity;
        }
    }
    return counts;
}

function formatBottleDelta(bottles: BottleCounts, sign: '-' | '+' | '×'): string {
    return BOTTLE_IDS
        .filter(id => bottles[id] > 0)
        .map(id => `${BOTTLE_LABELS[id]} ${sign}${bottles[id]}`)
        .join(', ');
}

// Odakle je kupac došao; null za porudžbine pre 01.11.2026, kad se izvor nije beležio
function opisIzvora(order: Order): string | null {
    if (!order.landing_at) return null;
    if (order.utm_medium === 'paid_social') return ['Meta reklama', order.utm_content || order.utm_campaign].filter(Boolean).join(' · ');
    if (order.utm_source) return [order.utm_source, order.utm_campaign].filter(Boolean).join(' · ');
    if (order.fbclid) return 'Link sa Facebooka ili Instagrama';
    if (order.referrer) return order.referrer;
    return 'Direktno';
}

const STATUS_CONFIG: Record<string, { label: string; color: string; bg: string }> = {
    pending: { label: 'Na čekanju', color: 'text-yellow-400', bg: 'bg-yellow-400/10 border-yellow-400/30' },
    confirmed: { label: 'Potvrđena', color: 'text-blue-400', bg: 'bg-blue-400/10 border-blue-400/30' },
    shipped: { label: 'Poslata', color: 'text-purple-400', bg: 'bg-purple-400/10 border-purple-400/30' },
    delivered: { label: 'Isporučena', color: 'text-green-400', bg: 'bg-green-400/10 border-green-400/30' },
    cancelled: { label: 'Otkazana', color: 'text-red-400', bg: 'bg-red-400/10 border-red-400/30' },
};

const ALL_STATUSES = ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled'];

export default function AdminDashboard() {
    const router = useRouter();
    const [orders, setOrders] = useState<Order[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [statusFilter, setStatusFilter] = useState<string>('all');
    const [searchQuery, setSearchQuery] = useState('');
    const [expandedOrder, setExpandedOrder] = useState<string | null>(null);
    const [updatingStatus, setUpdatingStatus] = useState<string | null>(null);

    // product_id -> na stanju na sajtu; proizvod bez reda u bazi je na stanju
    const [stock, setStock] = useState<Record<string, boolean>>({});
    // tačan broj fizičkih bočica na lageru za smokisa, congo, bafalo
    const [quantities, setQuantities] = useState<BottleCounts>({ smokisa: 0, congo: 0, bafalo: 0 });
    // vrednosti u poljima za unos tačnog stanja
    const [qtyDrafts, setQtyDrafts] = useState<Record<BottleId, string>>({ smokisa: '0', congo: '0', bafalo: '0' });
    // vrednosti u poljima za brzo dodavanje nove šarže
    const [batchInputs, setBatchInputs] = useState<Record<BottleId, string>>({ smokisa: '', congo: '', bafalo: '' });
    const [updatingStock, setUpdatingStock] = useState<string | null>(null);
    const [savingQty, setSavingQty] = useState<BottleId | null>(null);
    const [stockError, setStockError] = useState('');
    const [notice, setNotice] = useState('');

    const showNotice = useCallback((msg: string) => {
        setNotice(msg);
    }, []);

    useEffect(() => {
        if (!notice) return;
        const timer = setTimeout(() => setNotice(''), 5000);
        return () => clearTimeout(timer);
    }, [notice]);

    const fetchStock = useCallback(async () => {
        const { data, error } = await supabase
            .from('product_stock')
            .select('product_id, in_stock, quantity');

        if (error) {
            console.error('Failed to fetch stock:', error);
            setStockError('Stanje proizvoda nije moglo da se učita.');
            return;
        }

        setStockError('');
        setStock(Object.fromEntries((data || []).map(row => [row.product_id, row.in_stock])));

        const nextQty: BottleCounts = { smokisa: 0, congo: 0, bafalo: 0 };
        for (const row of data || []) {
            if (row.product_id === 'smokisa' || row.product_id === 'congo' || row.product_id === 'bafalo') {
                const pid: BottleId = row.product_id;
                nextQty[pid] = typeof row.quantity === 'number' ? row.quantity : 0;
            }
        }
        setQuantities(nextQty);
        setQtyDrafts({
            smokisa: String(nextQty.smokisa),
            congo: String(nextQty.congo),
            bafalo: String(nextQty.bafalo),
        });
    }, []);

    const fetchOrders = useCallback(async (showRefresh = false) => {
        if (showRefresh) setRefreshing(true);

        try {
            const { data: ordersData, error: ordersError } = await supabase
                .from('orders')
                .select('*')
                .order('created_at', { ascending: false });

            if (ordersError) throw ordersError;

            const { data: itemsData, error: itemsError } = await supabase
                .from('order_items')
                .select('*');

            if (itemsError) throw itemsError;

            const ordersWithItems: Order[] = (ordersData || []).map(order => ({
                ...order,
                items: (itemsData || [])
                    .filter(item => item.order_id === order.id)
                    .map(item => ({
                        product_name: item.product_name,
                        product_id: item.product_id,
                        quantity: item.quantity,
                        unit_price: item.unit_price,
                        total_price: item.total_price,
                    })),
            }));

            setOrders(ordersWithItems);
        } catch (err) {
            console.error('Failed to fetch orders:', err);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, []);

    useEffect(() => {
        fetchOrders();
        fetchStock();
    }, [fetchOrders, fetchStock]);

    const handleStockToggle = async (productId: string) => {
        const newValue = !(stock[productId] ?? true);
        setUpdatingStock(productId);
        setStockError('');
        try {
            const { error } = await supabase
                .from('product_stock')
                .upsert({ product_id: productId, in_stock: newValue }, { onConflict: 'product_id' });

            if (error) throw error;

            setStock(prev => ({ ...prev, [productId]: newValue }));
        } catch (err) {
            console.error('Failed to update stock:', err);
            setStockError('Promena nije sačuvana. Pokušaj ponovo.');
        } finally {
            setUpdatingStock(null);
        }
    };

    // Čuva tačan broj bočica (npr. posle popisa)
    const handleSaveExactQuantity = async (productId: BottleId) => {
        const parsed = parseInt(qtyDrafts[productId], 10);
        if (Number.isNaN(parsed)) {
            setStockError('Unesi ceo broj bočica.');
            return;
        }
        setSavingQty(productId);
        setStockError('');
        try {
            const { error } = await supabase
                .from('product_stock')
                .upsert(
                    {
                        product_id: productId,
                        in_stock: stock[productId] ?? true,
                        quantity: parsed,
                    },
                    { onConflict: 'product_id' }
                );

            if (error) throw error;

            setQuantities(prev => ({ ...prev, [productId]: parsed }));
            setQtyDrafts(prev => ({ ...prev, [productId]: String(parsed) }));
            showNotice(`${BOTTLE_LABELS[productId]}: postavljeno tačno stanje na ${parsed} kom.`);
        } catch (err) {
            console.error('Failed to save quantity:', err);
            setStockError('Količina nije sačuvana. Pokušaj ponovo.');
        } finally {
            setSavingQty(null);
        }
    };

    // Dodaje novu šaržu na postojeće stanje (atomski kroz RPC)
    const handleAddBatch = async (productId: BottleId) => {
        const delta = parseInt(batchInputs[productId], 10);
        if (Number.isNaN(delta) || delta === 0) {
            setStockError('Unesi koliko bočica dodaješ (npr. 30).');
            return;
        }
        setSavingQty(productId);
        setStockError('');
        try {
            const { data, error } = await supabase.rpc('adjust_product_stock', {
                p_product_id: productId,
                p_delta: delta,
            });

            if (error) throw error;

            const newQty = typeof data === 'number' ? data : quantities[productId] + delta;
            setQuantities(prev => ({ ...prev, [productId]: newQty }));
            setQtyDrafts(prev => ({ ...prev, [productId]: String(newQty) }));
            setBatchInputs(prev => ({ ...prev, [productId]: '' }));
            const znak = delta > 0 ? `+${delta}` : String(delta);
            showNotice(`${BOTTLE_LABELS[productId]}: ${znak} kom (sada na stanju: ${newQty} kom).`);
        } catch (err) {
            console.error('Failed to adjust stock:', err);
            setStockError('Dodavanje bočica nije uspelo. Pokušaj ponovo.');
        } finally {
            setSavingQty(null);
        }
    };

    const handleLogout = async () => {
        await supabase.auth.signOut();
        router.push('/admin/login');
    };

    // Promena statusa porudžbine + automatsko skidanje/vraćanje bočica sa lagera
    const handleStatusUpdate = async (orderId: string, newStatus: string) => {
        setUpdatingStatus(orderId);
        setStockError('');
        try {
            const { data, error } = await supabase.rpc('update_order_status_with_stock', {
                p_order_id: orderId,
                p_new_status: newStatus,
            });

            if (error) throw error;

            const result = data as {
                status: string;
                stock_deducted_at: string | null;
                stock_action: 'deducted' | 'restored' | 'none';
                bottles: BottleCounts;
            };

            setOrders(prev =>
                prev.map(o =>
                    o.id === orderId
                        ? { ...o, status: result.status, stock_deducted_at: result.stock_deducted_at }
                        : o
                )
            );

            if (result.stock_action !== 'none') {
                await fetchStock();
                const label = STATUS_CONFIG[newStatus]?.label || newStatus;
                if (result.stock_action === 'deducted') {
                    const txt = formatBottleDelta(result.bottles, '-');
                    showNotice(`${label} · skinuto sa lagera: ${txt || '0 bočica'}`);
                } else if (result.stock_action === 'restored') {
                    const txt = formatBottleDelta(result.bottles, '+');
                    showNotice(`${label} · vraćeno na lager: ${txt || '0 bočica'}`);
                }
            }
        } catch (err) {
            console.error('Failed to update status:', err);
            setStockError('Status porudžbine nije sačuvan. Pokušaj ponovo.');
        } finally {
            setUpdatingStatus(null);
        }
    };

    const formatPrice = (price: number) => price.toLocaleString('sr-RS');
    const formatDate = (dateStr: string) => {
        const d = new Date(dateStr);
        return d.toLocaleDateString('sr-RS', {
            day: '2-digit',
            month: '2-digit',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        });
    };

    // Koliko bočica trenutno čeka pakovanje i slanje (pending + confirmed, koje još nisu skinute)
    const pendingBottles = useMemo(() => {
        const total: BottleCounts = { smokisa: 0, congo: 0, bafalo: 0 };
        for (const o of orders) {
            if ((o.status === 'pending' || o.status === 'confirmed') && !o.stock_deducted_at) {
                const b = orderBottles(o.items);
                total.smokisa += b.smokisa;
                total.congo += b.congo;
                total.bafalo += b.bafalo;
            }
        }
        return total;
    }, [orders]);

    const totalBottlesInStock = quantities.smokisa + quantities.congo + quantities.bafalo;
    const totalPendingBottles = pendingBottles.smokisa + pendingBottles.congo + pendingBottles.bafalo;
    const possibleTrios = Math.max(0, Math.min(quantities.smokisa, quantities.congo, quantities.bafalo));
    const limitingBottle = BOTTLE_IDS.reduce((minId, id) =>
        quantities[id] < quantities[minId] ? id : minId
    , 'smokisa' as BottleId);

    // Filtrirane narudžbine
    const filteredOrders = orders.filter(order => {
        const matchesStatus = statusFilter === 'all' || order.status === statusFilter;
        const matchesSearch = searchQuery === '' ||
            order.customer_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
            order.customer_city.toLowerCase().includes(searchQuery.toLowerCase()) ||
            order.customer_phone.includes(searchQuery);
        return matchesStatus && matchesSearch;
    });

    // Statistike
    const totalRevenue = orders.reduce((sum, o) => o.status !== 'cancelled' ? sum + o.total_amount : sum, 0);
    const totalOrders = orders.filter(o => o.status !== 'cancelled').length;
    const avgOrderValue = totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0;

    // Najprodavaniji proizvod
    const productSales: Record<string, { name: string; qty: number }> = {};
    orders.forEach(o => {
        if (o.status === 'cancelled') return;
        o.items.forEach(item => {
            if (!productSales[item.product_id]) {
                productSales[item.product_id] = { name: item.product_name, qty: 0 };
            }
            productSales[item.product_id].qty += item.quantity;
        });
    });
    const topProduct = Object.values(productSales).sort((a, b) => b.qty - a.qty)[0];

    if (loading) {
        return (
            <div className="min-h-screen bg-[#050505] flex items-center justify-center">
                <div className="flex flex-col items-center gap-4">
                    <div className="w-8 h-8 border-2 border-primary border-t-transparent rounded-full animate-spin" />
                    <p className="text-gray-500 text-sm">Učitavam narudžbine...</p>
                </div>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-[#050505] text-white">
            {/* Header */}
            <header className="sticky top-0 z-50 bg-[#050505]/90 backdrop-blur-xl border-b border-white/5">
                <div className="max-w-7xl mx-auto px-4 md:px-8 py-4 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <LucideFlame size={24} className="text-primary" />
                        <h1 className="text-xl font-black tracking-tight">ZLO ADMIN</h1>
                    </div>
                    <button
                        onClick={handleLogout}
                        className="flex items-center gap-2 text-gray-400 hover:text-white transition-colors text-sm bg-white/5 border border-white/10 rounded-lg px-4 py-2 hover:border-white/20"
                    >
                        <LogOut size={16} />
                        Odjavi se
                    </button>
                </div>
            </header>

            <div className="max-w-7xl mx-auto px-4 md:px-8 py-8">
                {/* Toast obaveštenje za lager / status */}
                {notice && (
                    <div className="mb-6 bg-green-500/10 border border-green-500/30 text-green-300 rounded-xl px-4 py-3 text-sm flex items-center justify-between gap-3">
                        <span className="flex items-center gap-2">
                            <Check size={16} className="shrink-0 text-green-400" />
                            {notice}
                        </span>
                        <button
                            onClick={() => setNotice('')}
                            className="text-xs text-green-400/70 hover:text-green-200"
                        >
                            Zatvori
                        </button>
                    </div>
                )}

                {/* Stats Cards */}
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
                    <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-5 hover:border-white/20 transition-colors">
                        <div className="flex items-center gap-2 mb-3">
                            <div className="w-8 h-8 bg-green-500/10 rounded-lg flex items-center justify-center">
                                <TrendingUp size={16} className="text-green-400" />
                            </div>
                            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Zarada</span>
                        </div>
                        <p className="text-2xl md:text-3xl font-black">{formatPrice(totalRevenue)} <span className="text-sm font-normal text-gray-500">RSD</span></p>
                    </div>

                    <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-5 hover:border-white/20 transition-colors">
                        <div className="flex items-center gap-2 mb-3">
                            <div className="w-8 h-8 bg-blue-500/10 rounded-lg flex items-center justify-center">
                                <Package size={16} className="text-blue-400" />
                            </div>
                            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Narudžbine</span>
                        </div>
                        <p className="text-2xl md:text-3xl font-black">{totalOrders}</p>
                    </div>

                    <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-5 hover:border-white/20 transition-colors">
                        <div className="flex items-center gap-2 mb-3">
                            <div className="w-8 h-8 bg-purple-500/10 rounded-lg flex items-center justify-center">
                                <Users size={16} className="text-purple-400" />
                            </div>
                            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Prosek</span>
                        </div>
                        <p className="text-2xl md:text-3xl font-black">{formatPrice(avgOrderValue)} <span className="text-sm font-normal text-gray-500">RSD</span></p>
                    </div>

                    <div className="bg-white/[0.03] border border-white/10 rounded-2xl p-5 hover:border-white/20 transition-colors">
                        <div className="flex items-center gap-2 mb-3">
                            <div className="w-8 h-8 bg-yellow-500/10 rounded-lg flex items-center justify-center">
                                <Trophy size={16} className="text-yellow-400" />
                            </div>
                            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">Top Proizvod</span>
                        </div>
                        <p className="text-lg md:text-xl font-black truncate">{topProduct?.name || '—'}</p>
                        {topProduct && <p className="text-xs text-gray-500 mt-1">{topProduct.qty} prodato</p>}
                    </div>
                </div>

                {/* Lager bočica i stanje proizvoda */}
                <div className="mb-8">
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                        <div className="flex items-center gap-2">
                            <Boxes size={15} className="text-primary" />
                            <h2 className="text-xs font-bold text-gray-400 uppercase tracking-wider">
                                Lager bočica i stanje na sajtu
                            </h2>
                        </div>
                        <div className="flex items-center gap-3 text-xs text-gray-400">
                            <span>
                                Ukupno na stanju: <strong className="text-white">{totalBottlesInStock} kom</strong>
                            </span>
                            {totalPendingBottles > 0 && (
                                <span className="text-yellow-400">
                                    · Čeka slanje: <strong>{totalPendingBottles} kom</strong>
                                </span>
                            )}
                        </div>
                    </div>

                    {stockError && (
                        <p className="mb-3 text-sm text-red-400">{stockError}</p>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                        {PRODUCTS.map(product => {
                            const inStock = stock[product.id] ?? true;
                            const isUpdating = updatingStock === product.id;
                            const isBottle = product.id === 'smokisa' || product.id === 'congo' || product.id === 'bafalo';

                            if (!isBottle) {
                                // Trio Paket kartica: automatski prikaz koliko kompleta može da se spakuje
                                return (
                                    <div
                                        key={product.id}
                                        className="bg-white/[0.03] border border-white/10 rounded-2xl p-4 flex flex-col justify-between gap-4"
                                    >
                                        <div className="flex items-center gap-3">
                                            <div className="w-12 h-12 shrink-0 rounded-lg bg-black/50 flex items-center justify-center p-1">
                                                <img src={product.image} alt={product.name} className={`h-full w-auto object-contain ${inStock ? '' : 'opacity-40 grayscale'}`} />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <p className="font-bold text-sm truncate">{product.name}</p>
                                                <p className={`text-xs ${inStock ? 'text-green-400' : 'text-amber-400'}`}>
                                                    {inStock ? 'Na stanju' : 'Pravi se · rok 7 dana'}
                                                </p>
                                            </div>
                                            <button
                                                onClick={() => handleStockToggle(product.id)}
                                                disabled={isUpdating}
                                                role="switch"
                                                aria-checked={inStock}
                                                aria-label={`${product.name}: ${inStock ? 'na stanju' : 'nema na stanju'}`}
                                                className={`relative w-11 h-6 shrink-0 rounded-full transition-colors disabled:opacity-50 ${inStock ? 'bg-green-500' : 'bg-white/10'}`}
                                            >
                                                {isUpdating ? (
                                                    <Loader2 size={14} className="absolute inset-0 m-auto animate-spin text-white" />
                                                ) : (
                                                    <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${inStock ? 'translate-x-5' : ''}`} />
                                                )}
                                            </button>
                                        </div>

                                        <div className="border-t border-white/5 pt-3 space-y-2">
                                            <div className="flex items-baseline justify-between">
                                                <span className="text-xs text-gray-500 uppercase tracking-wider font-bold">Moguće paketa</span>
                                                <span className={`text-2xl font-black ${possibleTrios > 10 ? 'text-green-400' : possibleTrios > 0 ? 'text-amber-400' : 'text-red-400'}`}>
                                                    {possibleTrios}
                                                </span>
                                            </div>
                                            <p className="text-xs text-gray-500 leading-relaxed">
                                                1 Trio skida po 1 Smokišu, Čongo i Bafalo kad označiš <strong className="text-gray-300">Poslata</strong>.
                                            </p>
                                            <p className="text-xs text-gray-400">
                                                Ograničava: <span className="text-white font-semibold">{BOTTLE_LABELS[limitingBottle]}</span> ({quantities[limitingBottle]} kom)
                                            </p>
                                        </div>
                                    </div>
                                );
                            }

                            const bottleId = product.id as BottleId;
                            const qty = quantities[bottleId];
                            const draft = qtyDrafts[bottleId];
                            const parsedDraft = parseInt(draft, 10);
                            const isDirty = !Number.isNaN(parsedDraft) && parsedDraft !== qty;
                            const isSaving = savingQty === bottleId;
                            const waiting = pendingBottles[bottleId];
                            const qtyColor = qty > 15 ? 'text-green-400' : qty > 0 ? 'text-amber-400' : 'text-red-400';

                            return (
                                <div
                                    key={product.id}
                                    className="bg-white/[0.03] border border-white/10 rounded-2xl p-4 flex flex-col justify-between gap-3"
                                >
                                    {/* Zaglavlje kartice + prekidač za sajt */}
                                    <div className="flex items-center gap-3">
                                        <div className="w-12 h-12 shrink-0 rounded-lg bg-black/50 flex items-center justify-center p-1">
                                            <img src={product.image} alt={product.name} className={`h-full w-auto object-contain ${inStock ? '' : 'opacity-40 grayscale'}`} />
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="font-bold text-sm truncate">{product.name}</p>
                                            <p className={`text-xs ${inStock ? 'text-green-400' : 'text-amber-400'}`}>
                                                {inStock ? 'Na stanju' : 'Pravi se · rok 7 dana'}
                                            </p>
                                        </div>
                                        <button
                                            onClick={() => handleStockToggle(product.id)}
                                            disabled={isUpdating}
                                            role="switch"
                                            aria-checked={inStock}
                                            aria-label={`${product.name}: ${inStock ? 'na stanju' : 'nema na stanju'}`}
                                            className={`relative w-11 h-6 shrink-0 rounded-full transition-colors disabled:opacity-50 ${inStock ? 'bg-green-500' : 'bg-white/10'}`}
                                        >
                                            {isUpdating ? (
                                                <Loader2 size={14} className="absolute inset-0 m-auto animate-spin text-white" />
                                            ) : (
                                                <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${inStock ? 'translate-x-5' : ''}`} />
                                            )}
                                        </button>
                                    </div>

                                    {/* Trenutna količina + čeka slanje */}
                                    <div className="border-t border-white/5 pt-3 flex items-baseline justify-between gap-2">
                                        <div>
                                            <span className={`text-2xl font-black ${qtyColor}`}>{qty}</span>
                                            <span className="text-xs text-gray-500 ml-1.5">bočica</span>
                                        </div>
                                        {waiting > 0 && (
                                            <span className="text-xs text-yellow-400 bg-yellow-400/10 border border-yellow-400/20 px-2 py-0.5 rounded-full">
                                                Čeka: {waiting}
                                            </span>
                                        )}
                                    </div>

                                    {/* Postavi tačnu količinu */}
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            disabled={isSaving}
                                            onClick={() => {
                                                const cur = Number.isNaN(parsedDraft) ? qty : parsedDraft;
                                                setQtyDrafts(prev => ({ ...prev, [bottleId]: String(cur - 1) }));
                                            }}
                                            aria-label={`Smanji ${product.name}`}
                                            className="w-8 h-8 shrink-0 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-gray-400 hover:text-white hover:border-white/20 transition-colors"
                                        >
                                            <Minus size={14} />
                                        </button>
                                        <input
                                            type="number"
                                            value={draft}
                                            onChange={(e) => setQtyDrafts(prev => ({ ...prev, [bottleId]: e.target.value }))}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' && isDirty) handleSaveExactQuantity(bottleId);
                                            }}
                                            aria-label={`Tačan broj bočica za ${product.name}`}
                                            className="w-full min-w-0 h-8 bg-black/50 border border-white/10 rounded-lg px-2 text-center text-sm font-bold text-white focus:outline-none focus:border-primary"
                                        />
                                        <button
                                            type="button"
                                            disabled={isSaving}
                                            onClick={() => {
                                                const cur = Number.isNaN(parsedDraft) ? qty : parsedDraft;
                                                setQtyDrafts(prev => ({ ...prev, [bottleId]: String(cur + 1) }));
                                            }}
                                            aria-label={`Povećaj ${product.name}`}
                                            className="w-8 h-8 shrink-0 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center text-gray-400 hover:text-white hover:border-white/20 transition-colors"
                                        >
                                            <Plus size={14} />
                                        </button>
                                        <button
                                            type="button"
                                            disabled={!isDirty || isSaving}
                                            onClick={() => handleSaveExactQuantity(bottleId)}
                                            className={`h-8 px-2.5 shrink-0 rounded-lg text-xs font-bold transition-all ${
                                                isDirty
                                                    ? 'bg-primary hover:bg-red-700 text-white'
                                                    : 'bg-white/5 text-gray-600 cursor-default'
                                            }`}
                                        >
                                            {isSaving ? <Loader2 size={13} className="animate-spin" /> : 'Sačuvaj'}
                                        </button>
                                    </div>

                                    {/* Brzo dodavanje nove šarže */}
                                    <div className="flex items-center gap-1.5">
                                        <input
                                            type="number"
                                            min="1"
                                            placeholder="+ nova šarža"
                                            value={batchInputs[bottleId]}
                                            onChange={(e) => setBatchInputs(prev => ({ ...prev, [bottleId]: e.target.value }))}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter' && batchInputs[bottleId]) handleAddBatch(bottleId);
                                            }}
                                            aria-label={`Dodaj novu šaržu za ${product.name}`}
                                            className="w-full min-w-0 h-8 bg-white/[0.02] border border-white/10 rounded-lg px-2.5 text-xs text-white placeholder:text-gray-600 focus:outline-none focus:border-green-500/60"
                                        />
                                        <button
                                            type="button"
                                            disabled={!batchInputs[bottleId] || isSaving}
                                            onClick={() => handleAddBatch(bottleId)}
                                            className="h-8 px-2.5 shrink-0 rounded-lg text-xs font-bold bg-green-500/15 border border-green-500/30 text-green-300 hover:bg-green-500/25 disabled:opacity-40 disabled:cursor-default transition-colors"
                                        >
                                            + Dodaj
                                        </button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                </div>

                {/* Filters Bar */}
                <div className="flex flex-col md:flex-row gap-4 mb-6">
                    {/* Search */}
                    <div className="relative flex-1">
                        <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" />
                        <input
                            type="text"
                            placeholder="Pretraži po imenu, gradu ili telefonu..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full bg-white/5 border border-white/10 rounded-xl pl-11 pr-4 py-3 text-white text-sm focus:outline-none focus:border-primary transition-all placeholder:text-gray-600"
                        />
                    </div>

                    {/* Status Filter */}
                    <div className="flex gap-2 overflow-x-auto no-scrollbar">
                        <button
                            onClick={() => setStatusFilter('all')}
                            className={`px-4 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider whitespace-nowrap transition-all border ${statusFilter === 'all'
                                ? 'bg-white/10 border-white/20 text-white'
                                : 'bg-white/[0.02] border-white/5 text-gray-500 hover:text-white hover:border-white/10'
                                }`}
                        >
                            Sve ({orders.length})
                        </button>
                        {ALL_STATUSES.map(status => {
                            const cfg = STATUS_CONFIG[status];
                            const count = orders.filter(o => o.status === status).length;
                            return (
                                <button
                                    key={status}
                                    onClick={() => setStatusFilter(status)}
                                    className={`px-4 py-2.5 rounded-lg text-xs font-bold uppercase tracking-wider whitespace-nowrap transition-all border ${statusFilter === status
                                        ? `${cfg.bg} ${cfg.color}`
                                        : 'bg-white/[0.02] border-white/5 text-gray-500 hover:text-white hover:border-white/10'
                                        }`}
                                >
                                    {cfg.label} ({count})
                                </button>
                            );
                        })}
                    </div>

                    {/* Refresh */}
                    <button
                        onClick={() => { fetchOrders(true); fetchStock(); }}
                        disabled={refreshing}
                        className="p-3 bg-white/5 border border-white/10 rounded-xl text-gray-400 hover:text-white hover:border-white/20 transition-all shrink-0"
                    >
                        <RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />
                    </button>
                </div>

                {/* Orders List */}
                <div className="space-y-3">
                    {filteredOrders.length === 0 ? (
                        <div className="text-center py-16">
                            <Package size={48} className="mx-auto mb-4 text-gray-700" />
                            <p className="text-gray-500">Nema narudžbina{statusFilter !== 'all' ? ` sa statusom "${STATUS_CONFIG[statusFilter]?.label}"` : ''}</p>
                        </div>
                    ) : (
                        filteredOrders.map(order => {
                            const isExpanded = expandedOrder === order.id;
                            const statusCfg = STATUS_CONFIG[order.status] || STATUS_CONFIG.pending;
                            const bottles = orderBottles(order.items);
                            const bottleSummary = formatBottleDelta(bottles, '×');

                            return (
                                <div
                                    key={order.id}
                                    className="bg-white/[0.03] border border-white/10 rounded-2xl overflow-hidden hover:border-white/15 transition-colors"
                                >
                                    {/* Order Header Row */}
                                    <button
                                        onClick={() => setExpandedOrder(isExpanded ? null : order.id)}
                                        className="w-full flex items-center gap-4 p-4 md:p-5 text-left"
                                    >
                                        {/* Status Dot */}
                                        <div className={`w-2.5 h-2.5 rounded-full shrink-0 ${statusCfg.color.replace('text-', 'bg-')}`} />

                                        {/* Name & City */}
                                        <div className="flex-1 min-w-0">
                                            <h3 className="font-bold text-white text-sm md:text-base truncate">{order.customer_name}</h3>
                                            <div className="flex items-center gap-1.5 text-gray-500 text-xs mt-0.5">
                                                <MapPin size={12} />
                                                <span>{order.customer_city}</span>
                                            </div>
                                        </div>

                                        {/* Items count */}
                                        <div className="hidden md:block text-center shrink-0 w-20">
                                            <p className="text-xs text-gray-500">Stavke</p>
                                            <p className="font-bold text-sm">{order.items.reduce((s, i) => s + i.quantity, 0)}</p>
                                        </div>

                                        {/* Total */}
                                        <div className="text-right shrink-0 w-24 md:w-32">
                                            <p className="font-black text-sm md:text-base">{formatPrice(order.total_amount)} <span className="text-xs font-normal text-gray-500">RSD</span></p>
                                        </div>

                                        {/* Status Badge */}
                                        <div className={`shrink-0 px-3 py-1 rounded-full text-xs font-bold border ${statusCfg.bg} ${statusCfg.color} hidden md:block`}>
                                            {statusCfg.label}
                                        </div>

                                        {/* Date */}
                                        <div className="hidden lg:flex items-center gap-1.5 text-gray-500 text-xs shrink-0 w-36">
                                            <Clock size={12} />
                                            {formatDate(order.created_at)}
                                        </div>

                                        {/* Expand chevron */}
                                        <div className="shrink-0 text-gray-500">
                                            {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                                        </div>
                                    </button>

                                    {/* Expanded Details */}
                                    {isExpanded && (
                                        <div className="px-4 md:px-5 pb-5 border-t border-white/5 pt-4">
                                            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                                {/* Customer Info */}
                                                <div className="space-y-3">
                                                    <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider">Kupac</h4>
                                                    <div className="space-y-2">
                                                        <p className="text-sm text-white">{order.customer_name}</p>
                                                        <div className="flex items-center gap-2 text-gray-400 text-sm">
                                                            <Phone size={14} />
                                                            <a href={`tel:${order.customer_phone}`} className="hover:text-white transition-colors">
                                                                {order.customer_phone}
                                                            </a>
                                                        </div>
                                                        <div className="flex items-start gap-2 text-gray-400 text-sm">
                                                            <MapPin size={14} className="mt-0.5 shrink-0" />
                                                            <span>{order.customer_address}, {order.customer_city}</span>
                                                        </div>
                                                        {opisIzvora(order) && (
                                                            <p className="text-gray-400 text-sm">
                                                                <span className="text-gray-500">Izvor:</span> {opisIzvora(order)}
                                                            </p>
                                                        )}
                                                    </div>
                                                    <p className="text-xs text-gray-600 flex items-center gap-1.5">
                                                        <Clock size={12} />
                                                        {formatDate(order.created_at)}
                                                    </p>
                                                </div>

                                                {/* Order Items */}
                                                <div className="space-y-3">
                                                    <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider">Stavke</h4>
                                                    <div className="space-y-2">
                                                        {order.items.map((item, idx) => (
                                                            <div key={idx} className="flex items-center justify-between bg-white/[0.03] rounded-lg p-3">
                                                                <div>
                                                                    <p className="text-sm font-bold text-white">{item.product_name}</p>
                                                                    <p className="text-xs text-gray-500">{item.quantity}x {formatPrice(item.unit_price)} RSD</p>
                                                                </div>
                                                                <p className="font-bold text-sm">{formatPrice(item.total_price)}</p>
                                                            </div>
                                                        ))}
                                                    </div>
                                                    <div className="flex justify-between items-center pt-2 border-t border-white/5">
                                                        <span className="text-gray-400 text-sm font-medium">Ukupno:</span>
                                                        <span className="font-black text-lg">{formatPrice(order.total_amount)} <span className="text-xs font-normal text-gray-500">RSD</span></span>
                                                    </div>
                                                    {bottleSummary && (
                                                        <div className="bg-white/[0.02] border border-white/5 rounded-lg p-2.5 text-xs space-y-1">
                                                            <p className="text-gray-300">
                                                                <span className="text-gray-500">Za pakovanje:</span> {bottleSummary}
                                                            </p>
                                                            {order.stock_deducted_at ? (
                                                                <p className="text-green-400 flex items-center gap-1">
                                                                    <Check size={12} />
                                                                    Skinuto sa lagera
                                                                </p>
                                                            ) : order.status !== 'cancelled' ? (
                                                                <p className="text-gray-500">
                                                                    Skida se sa lagera kad označiš „Poslata“
                                                                </p>
                                                            ) : null}
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Status Management */}
                                                <div className="space-y-3">
                                                    <h4 className="text-xs font-bold text-gray-500 uppercase tracking-wider">Status</h4>
                                                    <div className="space-y-2">
                                                        {ALL_STATUSES.map(status => {
                                                            const cfg = STATUS_CONFIG[status];
                                                            const isActive = order.status === status;
                                                            const isUpdating = updatingStatus === order.id;
                                                            const willDeduct = !order.stock_deducted_at && (status === 'shipped' || status === 'delivered');
                                                            const willRestore = !!order.stock_deducted_at && (status === 'pending' || status === 'confirmed' || status === 'cancelled');

                                                            return (
                                                                <button
                                                                    key={status}
                                                                    onClick={() => !isActive && handleStatusUpdate(order.id, status)}
                                                                    disabled={isActive || isUpdating}
                                                                    className={`w-full text-left px-4 py-2.5 rounded-xl text-sm font-medium transition-all border flex items-center justify-between gap-2 ${isActive
                                                                        ? `${cfg.bg} ${cfg.color}`
                                                                        : 'bg-white/[0.02] border-white/5 text-gray-500 hover:text-white hover:border-white/15 cursor-pointer'
                                                                        } disabled:cursor-default`}
                                                                >
                                                                    <span className="flex items-center gap-2">
                                                                        {isUpdating && !isActive ? (
                                                                            <Loader2 size={14} className="animate-spin" />
                                                                        ) : (
                                                                            <div className={`w-2 h-2 rounded-full ${isActive ? cfg.color.replace('text-', 'bg-') : 'bg-gray-700'}`} />
                                                                        )}
                                                                        {cfg.label}
                                                                    </span>
                                                                    {!isActive && willDeduct && (
                                                                        <span className="text-[11px] text-purple-300/80">− lager</span>
                                                                    )}
                                                                    {!isActive && willRestore && (
                                                                        <span className="text-[11px] text-green-300/80">+ vraća lager</span>
                                                                    )}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })
                    )}
                </div>

                {/* Footer */}
                <div className="text-center py-8 text-gray-600 text-xs">
                    Zlo i Naopako Admin Panel · {orders.length} narudžbin{orders.length === 1 ? 'a' : 'e'}
                </div>
            </div>
        </div>
    );
}
