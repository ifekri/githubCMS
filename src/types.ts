export type Status = 'draft' | 'published';
export type Language = 'en' | 'fa';

export interface User {
  id: string;
  email: string;
  name: string;
  role: string;
  created_at?: string;
}

export interface Post {
  id: string;
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  category_id: string | null;
  tags: string[];
  status: Status;
  featured_image: string;
  author_id: string | null;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

export interface Page {
  id: string;
  title: string;
  slug: string;
  content: string;
  status: Status;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  description: string;
  created_at: string;
  updated_at: string;
}

export type MediaStatus = 'pending' | 'ready' | 'failed';

export interface MediaItem {
  id: string;
  filename: string;
  alt: string;
  status: MediaStatus;
  content_type: string;
  size_bytes: number;
  width: number | null;
  height: number | null;
  url: string;
  error: string;
  created_at: string;
  updated_at: string;
}

export interface Settings {
  id: number;
  language: Language;
  site_title: string;
  tagline: string;
  description: string;
  footer_text: string;
  site_url: string;
  og_image: string;
  keywords: string;
  google_verification: string;
  bing_verification: string;
  private_mode: boolean;
  allowed_ips: string;
  allow_search_engines: boolean;
  updated_at: string;
}

export interface AccessInfo {
  allowed: boolean;
  private_mode: boolean;
  allow_search_engines: boolean;
  client_ip: string;
}

export interface ListResponse<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export interface PostInput {
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  category_id: string | null;
  tags: string[];
  status: Status;
  featured_image: string;
}

export interface PageInput {
  title: string;
  slug: string;
  content: string;
  status: Status;
}

export interface CategoryInput {
  name: string;
  slug: string;
  description: string;
}

export type Currency = 'BTC' | 'TRX' | 'ETH';
export const CURRENCIES = ['BTC', 'TRX', 'ETH'] as const;
export type OrderStatus = 'pending' | 'paid';

export interface Product {
  id: string;
  title: string;
  slug: string;
  description: string;
  price: string;
  currency: Currency;
  image: string;
  file_key: string;
  file_name: string;
  file_content_type: string;
  status: Status;
  created_at: string;
  updated_at: string;
  published_at: string | null;
}

export interface ProductInput {
  title: string;
  slug: string;
  description: string;
  price: string;
  currency: Currency;
  image: string;
  file_key: string;
  file_name: string;
  file_content_type: string;
  status: Status;
}

export interface ProductFile {
  file_key: string;
  file_name: string;
  file_content_type: string;
  size_bytes: number;
}

export interface CryptoAddress {
  id: string;
  currency: Currency;
  address: string;
  label: string;
  active: boolean;
  created_at: string;
  updated_at: string;
}

export interface CryptoAddressInput {
  currency: Currency;
  address: string;
  label: string;
  active: boolean;
}

export interface Order {
  id: string;
  token: string;
  product_id: string | null;
  product_title: string;
  product_slug: string;
  amount: string;
  currency: Currency;
  address: string;
  customer_name: string;
  customer_email: string;
  status: OrderStatus;
  tx_hash: string;
  file_name: string;
  created_at: string;
  updated_at: string;
  paid_at: string | null;
}

export interface OrderInput {
  product_id: string;
  customer_name: string;
  customer_email: string;
}

export type CollectionName = 'posts' | 'pages' | 'categories' | 'products';
