type Lang = 'en' | 'fa';

const M = {
  invalidBody: ['Request body must be a JSON object', 'بدنه درخواست باید یک شیء JSON باشد'],
  required: ['This field is required', 'این فیلد الزامی است'],
  mustBeText: ['Must be text', 'باید متن باشد'],
  maxChars: ['At most {max} characters allowed', 'حداکثر {max} نویسه مجاز است'],
  invalidSlug: ['Slug may only contain letters, numbers and hyphens', 'نامک فقط می‌تواند شامل حروف، اعداد و خط تیره باشد'],
  invalidImageUrl: ['Image URL must start with http(s):// or /', 'آدرس تصویر باید با http(s):// یا / شروع شود'],
  invalidUrl: ['URL must start with http(s)://', 'آدرس باید با http(s):// شروع شود'],
  invalidEnum: ['Value must be one of {values}', 'مقدار باید یکی از {values} باشد'],
  invalidId: ['Invalid ID', 'شناسه نامعتبر است'],
  mustBeTextArray: ['Must be an array of text', 'باید آرایه‌ای از متن باشد'],
  maxItems: ['At most {max} items allowed', 'حداکثر {max} مورد مجاز است'],
  maxItemLength: ['Each item may be at most {max} characters', 'هر مورد حداکثر {max} نویسه مجاز است'],
  invalidTag: ['Tags may not contain / or \\', 'برچسب نباید شامل / یا \\ باشد'],
  validationFailed: ['Submitted data is not valid', 'اطلاعات وارد شده معتبر نیست'],
  payloadTooLarge: ['Request body is too large', 'حجم درخواست بیش از حد مجاز است'],
  invalidJson: ['Invalid JSON', 'JSON نامعتبر است'],
  slugTaken: ['This slug is already in use', 'این نامک (slug) قبلاً استفاده شده است'],
  invalidReference: ['Invalid reference (category)', 'ارجاع (دسته‌بندی) نامعتبر است'],
  internalError: ['Internal server error', 'خطای داخلی سرور'],
  notFound: ['Not found', 'موردی یافت نشد'],
  unauthorized: ['Sign in to perform this action', 'برای این عملیات باید وارد حساب شوید'],
  invalidStatus: ['Invalid status', 'وضعیت نامعتبر است'],
  invalidSort: ['Invalid sort parameter', 'پارامتر مرتب‌سازی نامعتبر است'],
  invalidOrder: ['Invalid sort order', 'ترتیب مرتب‌سازی نامعتبر است'],
  nothingToUpdate: ['No fields to update', 'هیچ فیلدی برای ویرایش ارسال نشده است'],
  imageNotFound: ['Image not found', 'تصویری یافت نشد'],
  mediaUnavailable: ['Image storage service is unavailable', 'سرویس ذخیره‌سازی تصاویر در دسترس نیست'],
  unsupportedMediaType: ['Only JPEG, PNG, WebP, GIF or AVIF images are allowed', 'فقط تصویر JPEG، PNG، WebP، GIF یا AVIF مجاز است'],
  imageTooLarge: ['Image must be 5 MB or smaller', 'حجم تصویر نباید بیشتر از ۵ مگابایت باشد'],
  emptyImage: ['Image file is empty', 'فایل تصویر خالی است'],
  storageStoreFailed: ['Could not store the image in object storage', 'ذخیره تصویر در فضای ابری ناموفق بود'],
  storageDeleteFailed: ['Could not delete the image from object storage', 'حذف تصویر از فضای ابری ناموفق بود'],
  missingCredentials: ['Enter your email and password', 'ایمیل و رمز عبور را وارد کنید'],
  invalidCredentials: ['Email or password is incorrect', 'ایمیل یا رمز عبور نادرست است'],
  accountNotFound: ['Account not found', 'حساب کاربری یافت نشد'],
  pathNotFound: ['Path not found', 'مسیر یافت نشد'],
  methodNotAllowed: ['Request method not allowed', 'متد درخواست مجاز نیست'],
  collectionNotFound: ['Collection not found', 'مجموعه یافت نشد'],
  mustBeBoolean: ['Must be true or false', 'باید درست یا نادرست باشد'],
  invalidDecimal: ['Enter a valid amount, e.g. 0.005', 'مبلغ معتبر وارد کنید، مثلاً ۰٫۰۰۵'],
  positiveAmount: ['Amount must be greater than zero', 'مبلغ باید بیشتر از صفر باشد'],
  invalidAddress: ['Enter a valid {currency} address', 'آدرس {currency} معتبر وارد کنید'],
  addressExists: ['This address is already saved for this currency', 'این آدرس قبلاً برای این ارز ثبت شده است'],
  fileRequiredToPublish: ['Upload the product file before publishing', 'برای انتشار، فایل محصول را بارگذاری کنید'],
  noAddress: ['No active payment address is configured for {currency} yet', 'هنوز آدرس پرداخت فعالی برای {currency} ثبت نشده است'],
  paymentRequired: ['Payment has not been confirmed for this order yet', 'پرداخت این سفارش هنوز تأیید نشده است'],
  fileUnavailable: ['File storage service is unavailable', 'سرویس ذخیره‌سازی فایل در دسترس نیست'],
  fileStoreFailed: ['Could not store the file in object storage', 'ذخیره فایل در فضای ابری ناموفق بود'],
  fileTooLarge: ['File must be 25 MB or smaller', 'حجم فایل نباید بیشتر از ۲۵ مگابایت باشد'],
  emptyFile: ['File is empty', 'فایل خالی است'],
  invalidEmail: ['Enter a valid email address', 'ایمیل معتبر وارد کنید'],
  productNotFound: ['Product not found', 'محصول یافت نشد'],
  productUnavailable: ['This product is not available for purchase', 'این محصول برای خرید در دسترس نیست'],
  accessDenied: ['This site is not available for your request', 'این سایت برای درخواست شما در دسترس نیست'],
  invalidAllowedIps: ['Invalid IP or CIDR in the allow list: {value}', 'آی‌پی یا محدوده نامعتبر در فهرست مجاز: {value}'],
} as const satisfies Record<string, readonly [string, string]>;

export type ServerMessageKey = keyof typeof M;

export function requestLang(request: Request): Lang {
  const header = (request.headers.get('accept-language') ?? '').toLowerCase();
  return header.split(',')[0]?.trim().startsWith('fa') ? 'fa' : 'en';
}

export function m(lang: Lang, key: ServerMessageKey, vars?: Record<string, string | number>): string {
  const template = M[key][lang === 'fa' ? 1 : 0];
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) => (name in vars ? String(vars[name]) : `{${name}}`));
}
