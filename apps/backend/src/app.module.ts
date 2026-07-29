import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AirportsModule } from './airports/airports.module';
import { ChatModule } from './chat/chat.module';
import { FlightsModule } from './flights/flights.module';
import { OffroadModule } from './offroad/offroad.module';
import { PrismaModule } from '@navira/database';
import { RedisModule } from './redis/redis.module';

@Module({
  imports: [
    PrismaModule,
    RedisModule,
    AirportsModule,
    ChatModule,
    FlightsModule,
    OffroadModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
