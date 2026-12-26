'use client';
// The round photo button at the top of the page and its menu.
import Link from 'next/link';
import {DropdownMenu} from 'radix-ui';
import {LogOut,Settings,User} from 'lucide-react';
import {avatar,type Profile,type Props} from './shared';

// Header menu for signed-in players: My journey, Settings, Sign out.
export function AccountMenu({t,profile,arabic}:{t:Props['t'];profile:Profile;arabic:boolean}) {
  // Signs out, then opens the home page fresh even if the request failed.
  async function signOut() {
    try {await fetch('/auth/signout',{method:'POST'})} finally {window.location.assign('/')}
  }
  return <DropdownMenu.Root dir={arabic?'rtl':'ltr'} modal={false}>
    <DropdownMenu.Trigger asChild><button className="avatar-btn" aria-label={t('Account menu','قائمة الحساب')}>{avatar(profile)}</button></DropdownMenu.Trigger>
    {/* Rendered inside the header, not a body portal, so the open menu stays within a page landmark. */}
      <DropdownMenu.Content className="account-menu" align="end" sideOffset={8} lang={arabic?'ar':'en'}>
        <DropdownMenu.Label className="account-menu-name">{profile.name}</DropdownMenu.Label>
        <DropdownMenu.Item asChild><Link href="/profile"><User size={16}/>{t('My journey','رحلتي')}</Link></DropdownMenu.Item>
        <DropdownMenu.Item asChild><Link href="/settings"><Settings size={16}/>{t('Settings','الإعدادات')}</Link></DropdownMenu.Item>
        <DropdownMenu.Separator className="account-menu-line"/>
        <DropdownMenu.Item onSelect={signOut}><LogOut size={16}/>{t('Sign out','تسجيل الخروج')}</DropdownMenu.Item>
      </DropdownMenu.Content>
  </DropdownMenu.Root>;
}
