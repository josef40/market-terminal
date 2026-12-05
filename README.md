# 📊 Market Terminal

Market terminal built with Spring Boot and Massive API. Featuring charting, screening, watchlist sorting, fast chart switching, and more.

## 🧬 Architecture
* **Frontend:** HTML, CSS, JavaScript
* **Backend:** Spring Boot 4.2.0
* **Database:** PostgreSQL

## 🔧 Prerequisites
* `JDK 25+`
* `Maven 3.x`

## 📐 Project Structure
```
market-terminal/
├── src/
│   └── main/
│       ├── java/
│       │   └── josef/
│       │       └── marketterminal/
│       │           ├── controller/
│       │           │   └── AppController.java
│       │           ├── dto/
│       │           │   └── ChartDtos.java
│       │           ├── model/
│       │           │   ├── ChartDrawing.java
│       │           │   ├── DailyBar.java
│       │           │   ├── HourlyBar.java
│       │           │   ├── SyncLog.java
│       │           │   ├── SyncState.java
│       │           │   ├── Ticker.java
│       │           │   └── WatchlistItem.java
│       │           ├── repository/
│       │           │   ├── ChartDrawingRepository.java
│       │           │   ├── DailyBarRepository.java
│       │           │   ├── HourlyBarRepository.java
│       │           │   ├── SyncLogRepository.java
│       │           │   ├── SyncStateRepository.java
│       │           │   ├── TickerRepository.java
│       │           │   └── WatchlistRepository.java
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
1. Create a PostgreSQL database called `marketterminal` and get an API key from [Massive](https://massive.com).
2. Create a `.env` file in the root folder and add your credentials:
   ```env
   MASSIVE_API_KEY=your_massive_key
   DB_USER=your_postgres_username
   DB_PASSWORD=your_postgres_password
   ```
3. Run `App.java`
4. Open **http://localhost:8080**
