# 視覺比對

這個資料夾只給開發與 CI 使用，不是網站頁面，也不會從網站連過去。

## 用途

`check.mjs` 會在本機啟動靜態伺服器，打開首頁與所有內頁，並在 1280 與 390 寬度檢查內頁的關鍵樣式是否仍對齊 `brand.css` 的 token：

- 標題字距與 H3 字重
- 卡片底色、邊框與陰影
- 眉標膠囊
- 內文字級與行高

另外會把目前的 `index.html` 和 `origin/main` 的首頁，在 1280 與 390 做逐像素比對。比對前會固定 `Math.random`，等待圖片載入，並在關閉平滑捲動與捲動錨定後把頁面與橫向照片列捲回起點。差異超過 0.01% 就失敗。

## 使用方式

```bash
cd tools/visual-check
npm install
npx playwright install chromium
npm run check
```

檢查失敗時會以非 0 結束。通過時會印出檢查頁數與寬度。
