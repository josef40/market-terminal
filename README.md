# 📊 Stock Screener

Stock Screener built with Spring Boot, Massive API, Nasdaq API, and SEC EDGAR. Featuring charting, screening, watchlist management, index and sector analysis, insider activity, and more.

## ✨ Features
* **Multi-Timeframe Charting:** `M` `W` `D` `1h` `15m` `1m`, moving averages (`10`, `20`, `50`, `200`), LOD indicator, zoom lock/stepper, and next earnings indicator
* **Drawing Tools:** Crosshair, Measure, Freehand Pencil, Horizontal Line, Trend Line, Box, and Text
* **Screener & Watchlist:** Automated screener (`20d $Vol ≥ $1M`, `20d ADR% ≥ 4%`, above `10` or `20` SMA), watchlist sections, color-tagging, sort by color, and position size calculator
* **Indices & Sectors:** Custom **Dinson Index (`?DI`)** (dollar-volume weighted, `1d`/`20d` toggle, wick scaling, expandable Top 100 Most Liquid panel), Major Market Indices (`SPY`, `QQQ`, `IWM`), and 11 US Sector ETFs
* **Holidays:** Interactive US market holidays & early closes calendar
* **Insider Activity (`/insider-activity`):** Today's SEC EDGAR Form 4 open-market buys with `$ Bought`, `% Owned`, cluster-buy ticker coloring, and one-click chart opening
* **Syncing & Backups:** Daily & hourly auto-sync, batch fetching, screener backup/restore, and sync logs

## 🧬 Architecture
* **Frontend:** HTML, CSS, JavaScript, LightweightCharts 4.2.3
* **Backend:** Spring Boot 4.2.0
* **Database:** PostgreSQL

## 🔧 Prerequisites
* `JDK 25+`
* `PostgreSQL`
* `Massive API key`

## 📐 Project Structure
```
stock-screener/
├── src/
│   └── main/
│       ├── java/
│       │   └── josef/
│       │       └── stockscreener/
│       │           ├── controller/
│       │           │   ├── AppController.java
│       │           │   └── PageController.java
│       │           ├── dto/
│       │           │   └── ChartDtos.java
│       │           ├── model/
│       │           │   ├── BatchFetchQueueItem.java
│       │           │   ├── ChartBarCache.java
│       │           │   ├── ChartDrawing.java
│       │           │   ├── DailyBar.java
│       │           │   ├── HourlyBar.java
│       │           │   ├── InsiderTrade.java
│       │           │   ├── SyncLog.java
│       │           │   ├── SyncState.java
│       │           │   ├── Ticker.java
│       │           │   ├── WatchlistItem.java
│       │           │   └── WatchlistSection.java
│       │           ├── repository/
│       │           │   ├── BatchFetchQueueRepository.java
│       │           │   ├── ChartBarCacheRepository.java
│       │           │   ├── ChartDrawingRepository.java
│       │           │   ├── DailyBarRepository.java
│       │           │   ├── HourlyBarRepository.java
│       │           │   ├── InsiderTradeRepository.java
│       │           │   ├── SyncLogRepository.java
│       │           │   ├── SyncStateRepository.java
│       │           │   ├── TickerRepository.java
│       │           │   ├── WatchlistRepository.java
│       │           │   └── WatchlistSectionRepository.java
│       │           ├── service/
│       │           │   ├── AppService.java
│       │           │   ├── ChartFetchService.java
│       │           │   ├── CustomIndexService.java
│       │           │   ├── IndicesSectorsSyncService.java
│       │           │   ├── InsiderService.java
│       │           │   ├── MarketCalendarService.java
│       │           │   ├── MassiveClient.java
│       │           │   ├── NasdaqClient.java
│       │           │   ├── ScreenerBackupService.java
│       │           │   ├── ScreenerService.java
│       │           │   ├── SecEdgarClient.java
│       │           │   ├── SyncLogService.java
│       │           │   ├── SyncService.java
│       │           │   └── UniverseSectorSyncService.java
│       │           └── App.java
│       └── resources/
│           ├── static/
│           │   ├── css/
│           │   │   ├── base.css
│           │   │   ├── chart.css
│           │   │   ├── panel.css
│           │   │   └── watchlist.css
│           │   ├── js/
│           │   │   ├── chart-controller.js
│           │   │   ├── chart-core.js
│           │   │   ├── data-fetch.js
│           │   │   ├── drawings.js
│           │   │   ├── fetching.js
│           │   │   ├── holidays.js
│           │   │   ├── indices-sectors.js
│           │   │   ├── insider.js
│           │   │   ├── list-panel.js
│           │   │   ├── main.js
│           │   │   ├── state.js
│           │   │   └── sync-ui.js
│           │   ├── favicon.png
│           │   ├── favicon.svg
│           │   ├── index.html
│           │   └── style.css
│           └── application.properties
├── pom.xml
└── README.md
```

## ⌨️ Keyboard Shortcuts
| Shortcut | Action |
| :--- | :--- |
| `↑` / `↓` | Flip through Screener / Watchlist / US Stocks / Indices & Sectors rows |
| `Space` / `RShift` | Mark or unmark stock in Watchlist (Screener tab), or toggle active color tag (Watchlist / Indices & Sectors) |
| `A–Z` | Start typing any ticker symbol directly to look it up (Charting mode) |
| `1` `2` `3` `4` `5` `6` | Switch timeframe (`D`, `1h`, `15m`, `1m`, `W`, `M`) |
| `Esc` | Return to Crosshair tool |
| `Ctrl+A` | Select all rows in Watchlist |
| `Ctrl+Z` / `Ctrl+Y` | Undo / Redo drawing (`Ctrl+Shift+Z` also redoes) |

## 📝 Instructions
1. Create a PostgreSQL database called `marketterminal` and get an API key from [Massive](https://massive.com).
2. Create a `.env` file in the root folder and add your credentials:
   ```env
   MASSIVE_API_KEY=your_massive_key
   DB_USER=your_postgres_username
   DB_PASSWORD=your_postgres_password
   ```
   > Optional: `massive.api.min-interval-ms` in `src/main/resources/application.properties` defaults to `12500` ms for free-tier rate limits and can be lowered for higher-tier plans.
3. Start the application using any of these options:
   * Run `App.java` from your IDE
   * Run via the Maven wrapper:
     ```powershell
     .\mvnw.cmd spring-boot:run
     ```
   * Build and run the JAR:
     ```powershell
     .\mvnw.cmd package
     java -jar target/stock-screener.jar
     ```
4. Open **http://localhost:8080**
