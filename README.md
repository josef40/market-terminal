# 📊 Market Terminal

Market terminal built with Spring Boot and Massive API. Featuring multi-timeframe charting, screening, watchlist management, interactive drawing tools, and more.

## ✨ Features
* Multi-Timeframe Charting `M` `W` `D` `H` `15m` `1m`
* Tools: Crosshair, Pencil, Measure, Horizontal Line, Trend Line, Box
* Watchlist
* Screener
* Daily Syncing
* Batch Fetching
* Sync Logs
* Drawing History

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
market-terminal/
├── src/
│   └── main/
│       ├── java/
│       │   └── josef/
│       │       └── marketterminal/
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
│       │           │   ├── SyncLog.java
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
│       │           │   ├── SentimentBreadthRepository.java
│       │           │   ├── SyncLogRepository.java
│       │           │   ├── SyncStateRepository.java
│       │           │   ├── TickerRepository.java
│       │           │   ├── WatchlistRepository.java
│       │           │   └── WatchlistSectionRepository.java
│       │           ├── service/
│       │           │   ├── AppService.java
│       │           │   ├── CustomIndexService.java
│       │           │   ├── MassiveClient.java
│       │           │   ├── NasdaqClient.java
│       │           │   ├── ScreenerBackupService.java
│       │           │   ├── ScreenerService.java
│       │           │   ├── SentimentBreadthService.java
│       │           │   ├── SyncService.java
│       │           │   └── YahooClient.java
│       │           └── App.java
│       └── resources/
│           ├── static/
│           │   ├── favicon.png
│           │   ├── favicon.svg
│           │   ├── index.html
│           │   ├── script.js
│           │   └── style.css
│           └── application.properties
├── pom.xml
└── README.md
```

## ⌨️ Keyboard Shortcuts
| Shortcut | Action |
| :--- | :--- |
| `↑` / `↓` or `J` / `K` | Flip through Screener / Watchlist / US Stocks rows |
| `Space` / `RShift` | Mark or unmark stock in Watchlist (Screener tab) |
| `A` `S` `D` `F` `G` | Color-tag selected row (Watchlist tab) |
| `Enter` | Open symbol search |
| `1` `2` `3` `4` | Switch timeframe (`D`, `H`, `15m`, `1m`) |
| `Q` | Crosshair tool (drag drawings to move, right-click to delete) |
| `W` | Freehand Pencil tool |
| `E` | Measure tool |
| `R` | Horizontal Line tool |
| `T` | Trend Line tool |
| `Y` | Box tool |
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
     java -jar target/market-terminal.jar
     ```
4. Open **http://localhost:8080**
