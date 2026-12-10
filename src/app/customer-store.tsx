import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useStore } from './store';
import { updateCart } from '../shared/domain/customer-domain';
import type { CartItem, Session } from '../shared/domain/types';

type CustomerStore = { cartOpen: boolean; openCart: () => void; closeCart: () => void; cart: CartItem[]; session: Session | null; setQuantity: (id: string, quantity: number) => boolean; add: (id: string, quantity?: number) => boolean; clearCart: () => void; signOut: () => void };
const Context = createContext<CustomerStore | null>(null);
function readCart(): CartItem[] { try { const value = JSON.parse(localStorage.getItem('szkc-customer-cart-v1') || '[]'); return Array.isArray(value) ? value.filter(i => typeof i.productId === 'string' && Number.isSafeInteger(i.quantity) && i.quantity > 0).reduce((items: CartItem[], i: CartItem) => items.some(v => v.productId === i.productId) ? items : [...items, i], []) : []; } catch { return []; } }
export function CustomerProvider({ children }: { children: ReactNode }) {
  const { db, toast, customerSession: session, customerAuth } = useStore();
  const [cartOpen, setCartOpen] = useState(false);
  const [cart, setCart] = useState<CartItem[]>(readCart);
  useEffect(() => { try { const serialized = JSON.stringify(cart); if (localStorage.getItem('szkc-customer-cart-v1') !== serialized) localStorage.setItem('szkc-customer-cart-v1', serialized); } catch { toast('Cart storage is unavailable. Keep this tab open until checkout.', true); } }, [cart]);
  useEffect(() => { const changed = (event: StorageEvent) => { if (event.key === 'szkc-customer-cart-v1') setCart(previous => { const next = readCart(); return JSON.stringify(previous) === JSON.stringify(next) ? previous : next; }); }; window.addEventListener('storage', changed); return () => window.removeEventListener('storage', changed); }, []);
  const setQuantity = (id: string, quantity: number) => { try { setCart(updateCart(db, cart, id, quantity)); return true; } catch (e) { toast(e instanceof Error ? e.message : 'Cart could not be updated.', true); return false; } };
  const add = (id: string, quantity = 1) => { const okay = setQuantity(id, (cart.find(i => i.productId === id)?.quantity || 0) + quantity); if (okay) toast('Added to your cart.'); return okay; };
  const signOut = async () => {
    try { await customerAuth('sign-out'); window.location.hash = 'shop'; }
    catch (error) { toast((error as Error).message, true); }
  };
  return <Context.Provider value={{ cartOpen, openCart: () => setCartOpen(true), closeCart: () => setCartOpen(false), cart, session, setQuantity, add, clearCart: () => setCart([]), signOut }}>{children}</Context.Provider>;
}
export function useCustomer() { const ctx = useContext(Context); if (!ctx) throw new Error('Customer provider is missing'); return ctx; }
