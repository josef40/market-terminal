# 📊 Stock Screener

...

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
└── src/
    └── main/
        ├── java/
        │   └── josef/
        │       └── stockscreener/
        │           ├── config/
        │           ├── controller/
        │           │   └── AppController.java
        │           ├── dto/
        │           ├── model/
        │           ├── repository/
        │           ├── service/
        │           │   ├── AppService.java
        │           └── App.java
        └── resources/
            └── static/
                ├── favicon.png
                ├── favicon.svg
                ├── index.html
                ├── script.js
                └── style.css
```

## 🚀 Getting Started
1. Create a PostgreSQL database called `stockscreener` and get API keys from [Twelve Data](https://twelvedata.com) and [Massive](https://massive.com).
2. Create a `.env` file in the root folder and add your credentials:
   ```env
   TWELVEDATA_API_KEY=your_twelvedata_key
   MASSIVE_API_KEY=your_massive_key
   DB_USER=your_postgres_username
   DB_PASSWORD=your_postgres_password
   ```
3. Run `App.java`
4. Open **http://localhost:8080**
