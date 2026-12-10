<?php

namespace Tests\Unit;

use App\Support\CampaignTypes;
use App\Support\NotificationPreferences;
use PHPUnit\Framework\TestCase;

class SqaRulesTest extends TestCase
{
    public function test_sqa_uni_01_only_supported_campaign_types_are_accepted(): void
    {
        $this->assertTrue(CampaignTypes::supported('donation'));
        $this->assertTrue(CampaignTypes::supported('reward'));
        $this->assertFalse(CampaignTypes::supported('equity'));
        $this->assertFalse(CampaignTypes::supported(null));
        $this->assertFalse(CampaignTypes::supported('Donation'));
    }

    public function test_sqa_uni_02_email_event_support_is_explicit(): void
    {
        $this->assertTrue(NotificationPreferences::supportsEmail('investment_confirmed'));
        $this->assertTrue(NotificationPreferences::supportsEmail('reward_shipped'));
        $this->assertFalse(NotificationPreferences::supportsEmail('unknown_event'));
    }
}
