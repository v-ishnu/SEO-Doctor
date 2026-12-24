'use client';

import { ChevronDown, CreditCard, Layers, LogOut, Shield, User } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { SignOutButton } from '@/components/SignOutButton';

export interface ProfileMenuProps {
  name: string | null;
  email: string | null;
  image: string | null;
  /** Human-readable plan name (e.g. "Free", "Pro", "Agency"). */
  planLabel: string;
  subscriptionStatus?: string;
  formattedEndDate?: string | null;
  isAdmin?: boolean;
}

function getInitials(displayName: string): string {
  const parts = displayName.trim().split(/\s+/).filter(Boolean);
  const first = parts[0];
  const last = parts[parts.length - 1];
  if (!first) return 'U';
  if (parts.length === 1 || !last) return first.slice(0, 2).toUpperCase();
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase();
}

export function ProfileMenu({
  name,
  email,
  image,
  planLabel,
  subscriptionStatus = 'ACTIVE',
  formattedEndDate = null,
  isAdmin = false,
}: ProfileMenuProps) {
  const [open, setOpen] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [livePlanLabel, setLivePlanLabel] = useState(planLabel);
  const [liveStatus, setLiveStatus] = useState(subscriptionStatus);
  const [liveEndDate, setLiveEndDate] = useState<string | null>(formattedEndDate);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    setLivePlanLabel(planLabel);
    setLiveStatus(subscriptionStatus);
    setLiveEndDate(formattedEndDate);
  }, [planLabel, subscriptionStatus, formattedEndDate]);

  // Live subscription synchronization without requiring logout/login.
  useEffect(() => {
    let active = true;
    async function refreshSubscription() {
      try {
        const res = await fetch('/api/account/subscription', { cache: 'no-store' });
        if (!res.ok || !active) return;
        const data = (await res.json()) as {
          subscription?: {
            planName: string;
            effectivePlanName: string;
            isActive: boolean;
            status: string;
            formattedEndDate: string | null;
          };
        };
        const snap = data.subscription;
        if (!snap || !active) return;
        setLivePlanLabel(snap.isActive ? snap.effectivePlanName : snap.planName);
        setLiveStatus(snap.status);
        setLiveEndDate(snap.formattedEndDate);
      } catch {
        // Ignore transient network errors
      }
    }

    const onUpdate = () => void refreshSubscription();
    window.addEventListener('seo-doctor:subscription-updated', onUpdate);
    window.addEventListener('focus', onUpdate);
    return () => {
      active = false;
      window.removeEventListener('seo-doctor:subscription-updated', onUpdate);
      window.removeEventListener('focus', onUpdate);
    };
  }, []);

  const displayName = (name?.trim() || email?.trim() || 'Account').trim();
  const planText = `${livePlanLabel} Plan`;
  const statusDetail =
    liveStatus === 'EXPIRED'
      ? liveEndDate
        ? `Expired: ${liveEndDate}`
        : 'Expired'
      : liveStatus === 'REVOKED'
        ? 'Revoked'
        : liveStatus === 'CANCELLED'
          ? 'Cancelled'
          : liveStatus === 'PENDING'
            ? 'Pending'
            : liveEndDate
              ? `Expires: ${liveEndDate}`
              : null;
  const initials = getInitials(displayName);
  const showImage = Boolean(image && !imgFailed);

  // Close when clicking outside.
  useEffect(() => {
    if (!open) return;
    function handlePointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [open]);

  // Close on Escape and return focus to trigger.
  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (!menuRef.current) return;
      const items = Array.from(
        menuRef.current.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])')
      );
      if (items.length === 0) return;

      const activeIdx = items.indexOf(document.activeElement as HTMLElement);
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        items[(activeIdx + 1) % items.length]?.focus();
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        items[(activeIdx - 1 + items.length) % items.length]?.focus();
      } else if (event.key === 'Home') {
        event.preventDefault();
        items[0]?.focus();
      } else if (event.key === 'End') {
        event.preventDefault();
        items[items.length - 1]?.focus();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex items-center gap-2.5 border bg-white px-2.5 py-1.5 text-left transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#FF3E00] motion-reduce:transition-none ${
          open ? 'border-[#0A0A0A]' : 'border-[#D8D8D0] hover:border-[#0A0A0A]'
        }`}
      >
        {showImage ? (
          // External Google OAuth avatar rendered directly to avoid widening image domains.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image ?? ''}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="h-7 w-7 shrink-0 border border-[#D8D8D0] object-cover"
          />
        ) : (
          <span
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center bg-[#0A0A0A] font-mono text-[10px] font-bold tracking-wider text-white"
          >
            {initials}
          </span>
        )}

        <span className="flex min-w-0 flex-col leading-tight">
          <span className="max-w-[120px] truncate text-xs font-bold text-[#0A0A0A] sm:max-w-[160px]">
            {displayName}
          </span>
          <span className="font-mono text-[10px] font-medium uppercase tracking-wider text-[#FF3E00]">
            {planText}
          </span>
          {statusDetail && (
            <span className="hidden font-mono text-[9px] text-[#5A5A55] sm:inline">
              {statusDetail}
            </span>
          )}
        </span>

        <ChevronDown
          aria-hidden="true"
          className={`h-3.5 w-3.5 shrink-0 text-[#5A5A55] transition-transform duration-150 motion-reduce:transition-none ${
            open ? 'rotate-180 text-[#0A0A0A]' : ''
          }`}
        />
      </button>

      <div
        id={menuId}
        ref={menuRef}
        role="menu"
        aria-label="Account menu"
        className={`absolute right-0 z-50 mt-1.5 w-60 max-w-[calc(100vw-2rem)] origin-top-right border border-[#0A0A0A] bg-white transition-all duration-150 motion-reduce:transition-none ${
          open
            ? 'pointer-events-auto translate-y-0 opacity-100'
            : 'pointer-events-none invisible -translate-y-1 opacity-0'
        }`}
      >
        {/* Account summary header */}
        <div className="border-b border-[#E8E8E0] bg-[#F5F5F2] px-4 py-3">
          <div className="truncate text-xs font-bold text-[#0A0A0A]">{displayName}</div>
          {email && (
            <div className="mt-0.5 truncate font-mono text-[10px] text-[#5A5A55]">{email}</div>
          )}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="inline-block border border-[#FF3E00]/40 bg-white px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase tracking-widest text-[#FF3E00]">
              {planText}
            </span>
            <span className="inline-block border border-[#D8D8D0] bg-white px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-[#5A5A55]">
              {liveStatus}
            </span>
          </div>
          {statusDetail && (
            <div className="mt-1 font-mono text-[10px] text-[#5A5A55]">{statusDetail}</div>
          )}
        </div>

        {/* Navigation links */}
        <div className="py-1">
          <Link
            href="/profile"
            role="menuitem"
            tabIndex={open ? 0 : -1}
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2.5 px-4 py-2.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[#0A0A0A] transition-colors hover:bg-[#F5F5F2] hover:text-[#FF3E00] focus:bg-[#F5F5F2] focus:text-[#FF3E00] focus:outline-none motion-reduce:transition-none"
          >
            <User className="h-3.5 w-3.5 shrink-0 text-[#5A5A55]" aria-hidden="true" />
            Profile
          </Link>

          <Link
            href="/scans"
            role="menuitem"
            tabIndex={open ? 0 : -1}
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2.5 px-4 py-2.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[#0A0A0A] transition-colors hover:bg-[#F5F5F2] hover:text-[#FF3E00] focus:bg-[#F5F5F2] focus:text-[#FF3E00] focus:outline-none motion-reduce:transition-none"
          >
            <Layers className="h-3.5 w-3.5 shrink-0 text-[#5A5A55]" aria-hidden="true" />
            My Scans
          </Link>

          <Link
            href="/billing"
            role="menuitem"
            tabIndex={open ? 0 : -1}
            onClick={() => setOpen(false)}
            className="flex w-full items-center gap-2.5 px-4 py-2.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[#0A0A0A] transition-colors hover:bg-[#F5F5F2] hover:text-[#FF3E00] focus:bg-[#F5F5F2] focus:text-[#FF3E00] focus:outline-none motion-reduce:transition-none"
          >
            <CreditCard className="h-3.5 w-3.5 shrink-0 text-[#5A5A55]" aria-hidden="true" />
            Billing
          </Link>

          {isAdmin && (
            <Link
              href="/admin"
              role="menuitem"
              tabIndex={open ? 0 : -1}
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2.5 px-4 py-2.5 font-mono text-[11px] font-medium uppercase tracking-wider text-[#FF3E00] transition-colors hover:bg-[#FF3E00]/10 focus:bg-[#FF3E00]/10 focus:outline-none motion-reduce:transition-none"
            >
              <Shield className="h-3.5 w-3.5 shrink-0 text-[#FF3E00]" aria-hidden="true" />
              Admin Dashboard
            </Link>
          )}
        </div>

        <div className="border-t border-[#E8E8E0]" role="separator" />

        {/* Logout reuses the existing CSRF-protected SignOutButton logic */}
        <div className="py-1">
          <SignOutButton
            label="Logout"
            busyLabel="Logging out…"
            role="menuitem"
            tabIndex={open ? 0 : -1}
            icon={<LogOut className="h-3.5 w-3.5 shrink-0 text-[#5A5A55]" aria-hidden="true" />}
            className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left font-mono text-[11px] font-medium uppercase tracking-wider text-[#0A0A0A] transition-colors hover:bg-[#FF3E00]/10 hover:text-[#B82D00] focus:bg-[#FF3E00]/10 focus:text-[#B82D00] focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none"
          />
        </div>
      </div>
    </div>
  );
}
