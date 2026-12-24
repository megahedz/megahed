FROM node:22-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server.js ./
COPY lib ./lib
COPY public ./public
# قاموس المكونات: data/ مستثنى من git إلا الملف ده، والحاوية لازم تشيله
COPY data ./data
COPY scripts ./scripts
# ورق البيت: المجلد بيتعمل هنا ملك المستخدم اللي الحاوية بتشتغل بيه. دوكر بينسخ المجلد ده
# (بمالكه) لأول volume بيتعمل، فالمستندات تبقى قابلة للكتابة من أول مرة بدل ما تطلع ملك root.
RUN mkdir -p /data/docs && chown -R node:node /data/docs
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
USER node
CMD ["node", "--no-warnings", "server.js"]
