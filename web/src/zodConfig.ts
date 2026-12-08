// İstemcide zod eval'siz (jitless) çalışır. Katı CSP (script-src 'self') altında zod v4'ün nesne şeması kurulurken
// yaptığı `new Function("")` yoklaması, yakalansa da securitypolicyviolation olarak bildirilir. Bu modül main.tsx'in
// ilk içe aktarımıdır: @os/domain ve @os/cost şemaları modül yüklenirken kurulduğundan ayar onlardan önce yapılmalı.
import { z } from 'zod';

z.config({ jitless: true });
