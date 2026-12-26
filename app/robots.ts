// Tells search engines which pages to leave alone: the API, sign-in and private screens.
import type {MetadataRoute} from 'next';
import {siteUrl} from '@/lib/site-metadata';
export default function robots():MetadataRoute.Robots{
  return {rules:{userAgent:'*',allow:'/',disallow:['/api/','/auth/','/admin','/profile','/settings','/play','/j/','/login','/reset-password']},sitemap:siteUrl+'/sitemap.xml'};
}
