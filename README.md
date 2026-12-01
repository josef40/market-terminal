# 📊 Stock Screener

Stock screener built with Spring Boot and Massive API. Featuring chart reading, watchlist sorting, and fast keyboard-based chart switching.

## 🧬 Architecture
* **Frontend:** HTML, CSS, JavaScript
* **Backend:** Spring Boot 4.2.0
* **Database:** PostgreSQL

## 🔧 Prerequisites
* `JDK 25+`
* `Maven 3.x`

## 📐 Project Structure
```
stock-screener/
├── src/
│   └── main/
│       ├── java/
│       │   └── josef/
│       │       └── stockscreener/
│       │           ├── config/
│       │           ├── controller/
│       │           │   └── AppController.java
│       │           ├── dto/
│       │           │   └── ChartDtos.java
│       │           ├── model/
│       │           │   ├── CrDailyBar.java
│       │           │   ├── CrHourlyBar.java
│       │           │   ├── CrSyncLog.java
│       │           │   ├── CrSyncState.java
│       │           │   ├── CrTicker.java
│       │           │   └── CrWatchlistItem.java
│       │           ├── repository/
│       │           │   ├── CrDailyBarRepository.java
│       │           │   ├── CrHourlyBarRepository.java
│       │           │   ├── CrSyncLogRepository.java
│       │           │   ├── CrSyncStateRepository.java
│       │           │   ├── CrTickerRepository.java
│       │           │   └── CrWatchlistRepository.java
│       │           ├── service/
│       │           │   ├── AppService.java
│       │           │   ├── MassiveClient.java
│       │           │   ├── ScreenerService.java
│       │           │   └── SyncService.java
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

## 🚀 Getting Started
1. Create a PostgreSQL database called `stockscreener` and get an API key from [Massive](https://massive.com).
2. Create a `.env` file in the root folder and add your credentials:
   ```env
   MASSIVE_API_KEY=your_massive_key
   DB_USER=your_postgres_username
   DB_PASSWORD=your_postgres_password
   ```
3. Run `App.java`
4. Open **http://localhost:8080**
