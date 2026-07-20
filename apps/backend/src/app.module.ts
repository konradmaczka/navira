import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AirportsModule } from './airports/airports.module';
import { ChatModule } from './chat/chat.module';
import { FlightsModule } from './flights/flights.module';
import { PrismaModule } from '@urloper/database';
import { RedisModule } from './redis/redis.module';

@Module({
  imports: [
    PrismaModule,
    RedisModule,
    AirportsModule,
    ChatModule,
    FlightsModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
