import { ApiClient, ApiError, type QueryParams } from './api.ts';
import { translate } from './i18n.ts';
import { slugify } from './slug.ts';
import type {
  AccessInfo,
  Category,
  CategoryInput,
  CollectionName,
  CryptoAddress,
  CryptoAddressInput,
  ListResponse,
  MediaItem,
  Order,
  OrderInput,
  OrderStatus,
  Page,
  PageInput,
  Post,
  PostInput,
  Product,
  ProductFile,
  ProductInput,
  Settings,
  Status,
  User,
} from '../types.ts';

type ListQuery = { limit?: number; offset?: number; sort?: string; order?: 'asc' | 'desc' };
export type PostQuery = ListQuery & { status?: Status; q?: string; category_id?: string; tag?: string; slug?: string };
export type PageQuery = ListQuery & { status?: Status; q?: string; slug?: string };
export type CategoryQuery = ListQuery & { q?: string; slug?: string };
export type ProductQuery = ListQuery & { status?: Status; q?: string; slug?: string };
export type OrderQuery = { status?: OrderStatus; limit?: number; offset?: number };

/** Domain-level repository over the REST API. Views talk to this, never to fetch directly. */
export class Cms {
  readonly api: ApiClient;

  constructor(api: ApiClient) {
    this.api = api;
  }

  // ── auth ────────────────────────────────────────────────────────────────
  login(email: string, password: string): Promise<{ token: string; user: User }> {
    return this.api.post('/auth/login', { email, password });
  }

  me(): Promise<User> {
    return this.api.get('/auth/me');
  }

  async logout(): Promise<void> {
    try {
      await this.api.post('/auth/logout');
    } catch {
      // stateless tokens: clearing the client session is what matters
    }
  }

  // ── settings ────────────────────────────────────────────────────────────
  getSettings(): Promise<Settings> {
    return this.api.get('/settings');
  }

  getAccess(): Promise<AccessInfo> {
    return this.api.get('/access');
  }

  saveSettings(patch: Partial<Omit<Settings, 'id' | 'updated_at'>>): Promise<Settings> {
    return this.api.put('/settings', patch);
  }

  // ── posts ───────────────────────────────────────────────────────────────
  listPosts(query: PostQuery = {}): Promise<ListResponse<Post>> {
    return this.api.get('/collections/posts', query as QueryParams);
  }

  getPost(id: string): Promise<Post> {
    return this.api.get(`/collections/posts/${encodeURIComponent(id)}`);
  }

  async findPostBySlug(slug: string): Promise<Post | null> {
    const res = await this.listPosts({ slug, limit: 1 });
    return res.items[0] ?? null;
  }

  createPost(input: PostInput): Promise<Post> {
    return this.api.post('/collections/posts', input);
  }

  updatePost(id: string, input: Partial<PostInput>): Promise<Post> {
    return this.api.patch(`/collections/posts/${encodeURIComponent(id)}`, input);
  }

  deletePost(id: string): Promise<void> {
    return this.api.delete(`/collections/posts/${encodeURIComponent(id)}`);
  }

  // ── pages ───────────────────────────────────────────────────────────────
  listPages(query: PageQuery = {}): Promise<ListResponse<Page>> {
    return this.api.get('/collections/pages', query as QueryParams);
  }

  getPage(id: string): Promise<Page> {
    return this.api.get(`/collections/pages/${encodeURIComponent(id)}`);
  }

  async findPageBySlug(slug: string): Promise<Page | null> {
    const res = await this.listPages({ slug, limit: 1 });
    return res.items[0] ?? null;
  }

  createPage(input: PageInput): Promise<Page> {
    return this.api.post('/collections/pages', input);
  }

  updatePage(id: string, input: Partial<PageInput>): Promise<Page> {
    return this.api.patch(`/collections/pages/${encodeURIComponent(id)}`, input);
  }

  deletePage(id: string): Promise<void> {
    return this.api.delete(`/collections/pages/${encodeURIComponent(id)}`);
  }

  // ── categories ──────────────────────────────────────────────────────────
  listCategories(query: CategoryQuery = {}): Promise<ListResponse<Category>> {
    return this.api.get('/collections/categories', query as QueryParams);
  }

  getCategory(id: string): Promise<Category> {
    return this.api.get(`/collections/categories/${encodeURIComponent(id)}`);
  }

  async findCategoryBySlug(slug: string): Promise<Category | null> {
    const res = await this.listCategories({ slug, limit: 1 });
    return res.items[0] ?? null;
  }

  createCategory(input: CategoryInput): Promise<Category> {
    return this.api.post('/collections/categories', input);
  }

  updateCategory(id: string, input: Partial<CategoryInput>): Promise<Category> {
    return this.api.patch(`/collections/categories/${encodeURIComponent(id)}`, input);
  }

  deleteCategory(id: string): Promise<void> {
    return this.api.delete(`/collections/categories/${encodeURIComponent(id)}`);
  }

  // ── products ────────────────────────────────────────────────────────────
  listProducts(query: ProductQuery = {}): Promise<ListResponse<Product>> {
    return this.api.get('/collections/products', query as QueryParams);
  }

  getProduct(id: string): Promise<Product> {
    return this.api.get(`/collections/products/${encodeURIComponent(id)}`);
  }

  async findProductBySlug(slug: string): Promise<Product | null> {
    const res = await this.listProducts({ slug, limit: 1 });
    return res.items[0] ?? null;
  }

  createProduct(input: ProductInput): Promise<Product> {
    return this.api.post('/collections/products', input);
  }

  updateProduct(id: string, input: Partial<ProductInput>): Promise<Product> {
    return this.api.patch(`/collections/products/${encodeURIComponent(id)}`, input);
  }

  deleteProduct(id: string): Promise<void> {
    return this.api.delete(`/collections/products/${encodeURIComponent(id)}`);
  }

  /** Uploads a paid product file to the private bucket and returns its storage reference. */
  uploadProductFile(file: File): Promise<ProductFile> {
    return this.api.upload<ProductFile>('/products/file', file, {
      'Content-Type': file.type || 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
    });
  }

  // ── crypto addresses ────────────────────────────────────────────────────
  listAddresses(query: ListQuery = {}): Promise<ListResponse<CryptoAddress>> {
    return this.api.get('/collections/crypto_addresses', query as QueryParams);
  }

  getAddress(id: string): Promise<CryptoAddress> {
    return this.api.get(`/collections/crypto_addresses/${encodeURIComponent(id)}`);
  }

  createAddress(input: CryptoAddressInput): Promise<CryptoAddress> {
    return this.api.post('/collections/crypto_addresses', input);
  }

  updateAddress(id: string, input: Partial<CryptoAddressInput>): Promise<CryptoAddress> {
    return this.api.patch(`/collections/crypto_addresses/${encodeURIComponent(id)}`, input);
  }

  deleteAddress(id: string): Promise<void> {
    return this.api.delete(`/collections/crypto_addresses/${encodeURIComponent(id)}`);
  }

  // ── orders ──────────────────────────────────────────────────────────────
  createOrder(input: OrderInput): Promise<Order> {
    return this.api.post('/orders', input);
  }

  getOrder(token: string): Promise<Order> {
    return this.api.get(`/orders/${encodeURIComponent(token)}`);
  }

  listOrders(query: OrderQuery = {}): Promise<ListResponse<Order>> {
    return this.api.get('/orders', query as QueryParams);
  }

  updateOrder(id: string, input: { status?: OrderStatus; tx_hash?: string }): Promise<Order> {
    return this.api.patch(`/orders/${encodeURIComponent(id)}`, input);
  }

  orderDownloadUrl(token: string): string {
    return `${this.api.baseUrl}/orders/${encodeURIComponent(token)}/download`;
  }

  // ── media ───────────────────────────────────────────────────────────────
  listMedia(query: { limit?: number; offset?: number } = {}): Promise<ListResponse<MediaItem>> {
    return this.api.get('/media', query as QueryParams);
  }

  getMedia(id: string): Promise<MediaItem> {
    return this.api.get(`/media/${encodeURIComponent(id)}`);
  }

  deleteMedia(id: string): Promise<void> {
    return this.api.delete(`/media/${encodeURIComponent(id)}`);
  }

  /** Uploads an image, then waits for the storage trigger + `media` function to optimize it. */
  async uploadMedia(file: File): Promise<MediaItem> {
    if (!file.type.startsWith('image/')) {
      throw new ApiError(422, translate(this.api.lang, 'error.imageOnly'), 'unsupported_media_type');
    }
    const created = await this.api.upload<MediaItem>('/media', file, {
      'Content-Type': file.type,
      'X-File-Name': encodeURIComponent(file.name),
    });
    const deadline = Date.now() + 45_000;
    let item = created;
    while (item.status === 'pending' && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      item = await this.api.get<MediaItem>(`/media/${encodeURIComponent(item.id)}`);
    }
    if (item.status === 'failed') {
      throw new ApiError(422, item.error || translate(this.api.lang, 'error.mediaFailed'), 'media_failed');
    }
    if (item.status !== 'ready') {
      throw new ApiError(504, translate(this.api.lang, 'error.mediaTimeout'), 'media_timeout');
    }
    return item;
  }

  // ── helpers ─────────────────────────────────────────────────────────────
  /** Returns a slug that is free in the collection, appending -2, -3, … when taken. */
  async uniqueSlug(collection: CollectionName, base: string, excludeId?: string): Promise<string> {
    const root = slugify(base) || 'item';
    let candidate = root;
    for (let n = 2; n < 1000; n++) {
      const res = await this.api.get<ListResponse<{ id: string }>>(`/collections/${collection}`, { slug: candidate, limit: 1 });
      const hit = res.items[0];
      if (!hit || hit.id === excludeId) return candidate;
      candidate = `${root}-${n}`;
    }
    return `${root}-${Date.now()}`;
  }
}
