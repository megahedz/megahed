# بروكسي دوكر: صغير ومقفول، مابيخدمش أي حاجة غير قائمة مسارات ثابتة.
FROM node:22-alpine
WORKDIR /app
COPY proxy.mjs .
EXPOSE 2375
CMD ["node", "proxy.mjs"]
